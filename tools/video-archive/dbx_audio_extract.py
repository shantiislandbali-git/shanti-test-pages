#!/usr/bin/env python3
"""
Extract the AUDIO track (and one keyframe per N seconds) from a big MP4/MOV
that lives in Dropbox, WITHOUT downloading the video data.

How: read the file's index box (moov) with HTTP Range requests, find where each
audio chunk lives, download only those byte ranges, rebuild a playable audio
file with ffmpeg. Video keyframes are fetched the same way (one sample each).

Only reads Dropbox (scopes files.metadata.read + files.content.read).
Python 3.9+ stdlib + ffmpeg in PATH. No pip packages.

Usage:
  dbx_audio_extract.py --dbx-path "/Online Course/Teaching practice/part 4/LVA7299.MP4" \
      --root-ns 13206394243 --out OUTDIR [--frame-every 60]
  dbx_audio_extract.py --url http://127.0.0.1:8000/test.mov --out OUTDIR   (local test)

Auth for Dropbox (macOS Keychain, service "shanti-dropbox"):
  account "app_key"  -> Dropbox App key (PKCE app, no secret needed)
  account "refresh"  -> refresh token
"""
import argparse, json, os, struct, subprocess, sys, threading, time, urllib.parse, urllib.request
import http.client
from concurrent.futures import ThreadPoolExecutor

# ---------------------------------------------------------------- byte source
class Source:
    def __init__(self, size):
        self.size = size
        self.bytes_read = 0
        self.lock = threading.Lock()

    def read(self, off, length):
        raise NotImplementedError

    def _count(self, n):
        with self.lock:
            self.bytes_read += n


class HttpSource(Source):
    """Generic Range reader over HTTP(S); one persistent connection per thread."""
    def __init__(self, url, extra_headers=None, method="GET", size=None):
        self.url = urllib.parse.urlsplit(url)
        self.extra = extra_headers or {}
        self.method = method
        self.local = threading.local()
        if size is None:
            size = self._probe_size()
        super().__init__(size)

    def _conn(self):
        c = getattr(self.local, "c", None)
        if c is None:
            cls = http.client.HTTPSConnection if self.url.scheme == "https" else http.client.HTTPConnection
            c = cls(self.url.netloc, timeout=120)
            self.local.c = c
        return c

    def _request(self, headers):
        path = self.url.path + (("?" + self.url.query) if self.url.query else "")
        for attempt in range(10):
            try:
                c = self._conn()
                h = dict(self.extra); h.update(headers)
                c.request(self.method, path, headers=h)
                r = c.getresponse()
                data = r.read()
                if r.status in (200, 206):
                    return r, data
                if r.status in (401,) and hasattr(self, "on_401"):
                    self.on_401(); continue
                if r.status in (429, 500, 502, 503, 504):
                    ra = r.getheader("Retry-After")
                    time.sleep(float(ra) if ra and ra.replace(".", "").isdigit() else min(2 ** attempt, 60))
                    continue
                raise RuntimeError(f"HTTP {r.status}: {data[:300]!r}")
            except (http.client.HTTPException, OSError) as e:
                self.local.c = None
                if attempt == 9:
                    raise
                time.sleep(2 ** attempt)
        raise RuntimeError("too many retries")

    def _probe_size(self):
        r, data = self._request({"Range": "bytes=0-0"})
        cr = r.getheader("Content-Range")  # bytes 0-0/12345
        if cr and "/" in cr:
            return int(cr.split("/")[-1])
        return len(data)

    def read(self, off, length):
        if length <= 0:
            return b""
        end = min(off + length, self.size) - 1
        r, data = self._request({"Range": f"bytes={off}-{end}"})
        if r.status == 200 and len(data) == self.size:  # server ignored Range
            data = data[off:end + 1]
        self._count(len(data))
        return data


def keychain(account):
    try:
        return subprocess.check_output(
            ["security", "find-generic-password", "-s", "shanti-dropbox", "-a", account, "-w"],
            stderr=subprocess.DEVNULL).decode().strip()
    except Exception:
        return os.environ.get("SHANTI_DBX_" + account.upper())


_token_cache = {"t": None, "exp": 0}
_token_lock = threading.Lock()

def dbx_access_token(force=False):
    with _token_lock:
        if not force and _token_cache["t"] and time.time() < _token_cache["exp"] - 300:
            return _token_cache["t"]
        body = urllib.parse.urlencode({
            "grant_type": "refresh_token",
            "refresh_token": keychain("refresh"),
            "client_id": keychain("app_key"),
        }).encode()
        with urllib.request.urlopen("https://api.dropboxapi.com/oauth2/token", body, timeout=60) as r:
            j = json.load(r)
        _token_cache["t"] = j["access_token"]
        _token_cache["exp"] = time.time() + int(j.get("expires_in", 14400))
        return _token_cache["t"]


class DropboxSource(HttpSource):
    def __init__(self, dbx_path, root_ns=None):
        self.dbx_path = dbx_path
        self.root_ns = root_ns
        size = self._metadata()["size"]
        super().__init__("https://content.dropboxapi.com/2/files/download",
                         self._headers(), method="POST", size=size)

    def _headers(self):
        h = {"Authorization": "Bearer " + dbx_access_token(),
             "Dropbox-API-Arg": json.dumps({"path": self.dbx_path}, ensure_ascii=True)}
        if self.root_ns:
            h["Dropbox-API-Path-Root"] = json.dumps({".tag": "root", "root": str(self.root_ns)})
        return h

    def on_401(self):
        dbx_access_token(force=True)
        self.extra = self._headers()

    def _metadata(self):
        req = urllib.request.Request(
            "https://api.dropboxapi.com/2/files/get_metadata",
            data=json.dumps({"path": self.dbx_path, "include_media_info": True}).encode(),
            headers={"Authorization": "Bearer " + dbx_access_token(),
                     "Content-Type": "application/json",
                     **({"Dropbox-API-Path-Root": json.dumps({".tag": "root", "root": str(self.root_ns)})}
                        if self.root_ns else {})})
        with urllib.request.urlopen(req, timeout=60) as r:
            self.meta = json.load(r)
        return self.meta


class LinkSource(Source):
    """Single-use links (Dropbox connector download_link): each link = ONE request.
    Needs up to 3 links per file: head block, tail block (moov at end), full stream.
    The full stream is read once, keeping only the needed byte ranges (no disk)."""
    HEAD = 4 * 1024 * 1024

    def __init__(self, links):
        self.links = list(links)
        self.blocks = []  # (offset, bytes)
        r, data, total = self._get(self.HEAD and f"bytes=0-{self.HEAD - 1}", keep_open=False)
        super().__init__(total)
        self.blocks.append((0, data))
        self._count(len(data))

    def _next_link(self):
        if not self.links:
            raise RuntimeError("out of single-use links")
        return self.links.pop(0)

    def _get(self, rng, keep_open):
        u = urllib.parse.urlsplit(self._next_link())
        cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
        c = cls(u.netloc, timeout=300)
        c.request("GET", u.path + (("?" + u.query) if u.query else ""), headers={"Range": rng} if rng else {})
        r = c.getresponse()
        if r.status not in (200, 206):
            raise RuntimeError(f"HTTP {r.status}: {r.read(300)!r}")
        cr = r.getheader("Content-Range")
        total = int(cr.split("/")[-1]) if cr else int(r.getheader("Content-Length"))
        if keep_open:
            return r, None, total
        return r, r.read(), total

    def read(self, off, length):
        for bo, b in self.blocks:
            if bo <= off and off + length <= bo + len(b):
                return b[off - bo: off - bo + length]
        # not cached: fetch everything from off to EOF (tail with moov), max 512 MB
        if self.size - off > 512 * 1024 * 1024:
            raise RuntimeError("random read far from EOF in link mode")
        r, data, _ = self._get(f"bytes={off}-{self.size - 1}", keep_open=False)
        self._count(len(data))
        self.blocks.append((off, data))
        return data[:length]

    def stream_collect(self, ranges):
        """One full GET; return {off: bytes} for each wanted (off, len)."""
        want = sorted(set(ranges))
        res = {}
        pre = getattr(self, "pre", {})
        if pre and all(o in pre and len(pre[o]) == l for o, l in want):
            return {o: pre[o] for o, l in want}
        # serve what is already cached
        rest = []
        for off, ln in want:
            hit = None
            for bo, b in self.blocks:
                if bo <= off and off + ln <= bo + len(b):
                    hit = b[off - bo: off - bo + ln]
            if hit is not None:
                res[off] = hit
            else:
                rest.append((off, ln))
        if not rest:
            return res
        start = rest[0][0]
        r, _, _ = self._get(f"bytes={start}-{self.size - 1}", keep_open=True)
        pos = start; i = 0; parts = {}
        while i < len(rest):
            block = r.read(8 * 1024 * 1024)
            if not block:
                break
            self._count(len(block))
            bend = pos + len(block)
            j = i
            while j < len(rest) and rest[j][0] < bend:
                off, ln = rest[j]
                a = max(off, pos); b = min(off + ln, bend)
                if b > a:
                    parts.setdefault(off, []).append(block[a - pos:b - pos])
                if off + ln <= bend:
                    if j == i:
                        i += 1
                j += 1
            pos = bend
        r.close()
        for off, ln in rest:
            res[off] = b"".join(parts.get(off, []))
            if len(res[off]) != ln:
                raise RuntimeError(f"short range at {off}")
        return res


# ---------------------------------------------------------------- ISO BMFF parsing
CONTAINERS = {b"moov", b"trak", b"mdia", b"minf", b"stbl", b"edts", b"dinf", b"udta"}

def iter_boxes(buf, start=0, end=None):
    end = len(buf) if end is None else end
    p = start
    while p + 8 <= end:
        size, typ = struct.unpack(">I4s", buf[p:p + 8])
        hdr = 8
        if size == 1:
            size = struct.unpack(">Q", buf[p + 8:p + 16])[0]; hdr = 16
        elif size == 0:
            size = end - p
        if size < hdr:
            break
        yield typ, p + hdr, p + size
        p += size


def find_top_level(src):
    """Walk top-level boxes with tiny Range reads; return (moov_offset, moov_size)."""
    p = 0
    while p < src.size:
        h = src.read(p, 16)
        if len(h) < 8:
            break
        size, typ = struct.unpack(">I4s", h[:8])
        if size == 1:
            size = struct.unpack(">Q", h[8:16])[0]
        elif size == 0:
            size = src.size - p
        if typ == b"moov":
            return p, size
        if size < 8:
            break
        p += size
    raise RuntimeError("moov box not found (fragmented MP4 or not an MP4/MOV)")


def child(buf, s, e, name):
    for t, cs, ce in iter_boxes(buf, s, e):
        if t == name:
            return cs, ce
    return None


def parse_track(buf, s, e):
    tr = {}
    mdia = child(buf, s, e, b"mdia")
    if not mdia:
        return None
    mdhd = child(buf, *mdia, b"mdhd")
    v = buf[mdhd[0]]
    if v == 1:
        tr["timescale"], tr["duration"] = struct.unpack(">IQ", buf[mdhd[0] + 20:mdhd[0] + 32])
    else:
        tr["timescale"], tr["duration"] = struct.unpack(">II", buf[mdhd[0] + 12:mdhd[0] + 20])
    hdlr = child(buf, *mdia, b"hdlr")
    tr["handler"] = buf[hdlr[0] + 8:hdlr[0] + 12].decode("latin1")
    minf = child(buf, *mdia, b"minf")
    stbl = child(buf, *minf, b"stbl")
    st = {}
    for t, cs, ce in iter_boxes(buf, *stbl):
        st[t] = (cs, ce)
    # stsd
    cs, ce = st[b"stsd"]
    entry_size, fmt = struct.unpack(">I4s", buf[cs + 8:cs + 16])
    es, ee = cs + 16, cs + 8 + entry_size  # entry payload after size+type
    tr["fmt"] = fmt.decode("latin1")
    tr["stsd_entry"] = (es, ee)
    # stsz
    cs, _ = st[b"stsz"]
    ssize, count = struct.unpack(">II", buf[cs + 4:cs + 12])
    if ssize:
        tr["sizes"] = None; tr["fixed_size"] = ssize; tr["nsamples"] = count
    else:
        tr["sizes"] = list(struct.unpack(f">{count}I", buf[cs + 12:cs + 12 + 4 * count]))
        tr["fixed_size"] = 0; tr["nsamples"] = count
    # stsc
    cs, _ = st[b"stsc"]
    n = struct.unpack(">I", buf[cs + 4:cs + 8])[0]
    tr["stsc"] = [struct.unpack(">III", buf[cs + 8 + 12 * i:cs + 20 + 12 * i]) for i in range(n)]
    # stco / co64
    if b"stco" in st:
        cs, _ = st[b"stco"]; n = struct.unpack(">I", buf[cs + 4:cs + 8])[0]
        tr["chunks"] = list(struct.unpack(f">{n}I", buf[cs + 8:cs + 8 + 4 * n]))
    else:
        cs, _ = st[b"co64"]; n = struct.unpack(">I", buf[cs + 4:cs + 8])[0]
        tr["chunks"] = list(struct.unpack(f">{n}Q", buf[cs + 8:cs + 8 + 8 * n]))
    # stts
    cs, _ = st[b"stts"]
    n = struct.unpack(">I", buf[cs + 4:cs + 8])[0]
    tr["stts"] = [struct.unpack(">II", buf[cs + 8 + 8 * i:cs + 16 + 8 * i]) for i in range(n)]
    # stss
    if b"stss" in st:
        cs, _ = st[b"stss"]; n = struct.unpack(">I", buf[cs + 4:cs + 8])[0]
        tr["stss"] = list(struct.unpack(f">{n}I", buf[cs + 8:cs + 8 + 4 * n]))
    else:
        tr["stss"] = None
    return tr


def samples_per_chunk(tr):
    """Yield samples-in-chunk for each chunk index (0-based)."""
    out = []
    stsc = tr["stsc"]; nch = len(tr["chunks"])
    for i, (first, spc, _d) in enumerate(stsc):
        last = stsc[i + 1][0] - 1 if i + 1 < len(stsc) else nch
        out.extend([spc] * (last - first + 1))
    return out[:nch]


# ---------------------------------------------------------------- audio
def audio_format(buf, tr):
    """Return dict describing how to rebuild the audio stream."""
    es, ee = tr["stsd_entry"]
    # SoundDescription: 6 reserved + 2 dref idx, then version(2) rev(2) vendor(4) ch(2) bits(2) comp(2) pkt(2) rate(4)
    b = es + 8
    ver, = struct.unpack(">H", buf[b:b + 2])
    ch, bits = struct.unpack(">HH", buf[b + 8:b + 12])
    rate = struct.unpack(">I", buf[b + 16:b + 20])[0] >> 16
    info = {"fmt": tr["fmt"], "version": ver, "channels": ch, "bits": bits, "rate": rate}
    ext = b + 20
    if ver == 1:
        spp, bpp, bpf, bps = struct.unpack(">IIII", buf[ext:ext + 16])
        info["bytes_per_frame"] = bpf; ext += 16
    elif ver == 2:
        # v2: sizeOfStructOnly(4) rate(8,double) ch(4) always7F000000(4) bits(4) flags(4) bytesPerPacket(4) lpcmFramesPerPacket(4)
        _sz, rate_d, ch2, _a, bits2, flags, bpp2, _fpp = struct.unpack(">IdIIIIII", buf[ext:ext + 36])
        info.update(rate=int(rate_d), channels=ch2, bits=bits2, flags=flags, bytes_per_frame=bpp2)
        ext += 36
    # child boxes (esds, pcmC, chan ...) — search inside the entry
    for t, cs, ce in iter_boxes(buf, ext, ee):
        if t == b"esds":
            info["asc"] = parse_esds(buf[cs:ce])
        elif t == b"pcmC":
            info["pcmC_flags"] = buf[cs + 4]; info["bits"] = buf[cs + 5]
        elif t == b"wave":  # QuickTime wrapper may hold esds
            for t2, c2, e2 in iter_boxes(buf, cs, ce):
                if t2 == b"esds":
                    info["asc"] = parse_esds(buf[c2:e2])
    return info


def parse_esds(b):
    p = 4  # version/flags
    def rd_desc(p):
        tag = b[p]; p += 1; ln = 0
        for _ in range(4):
            x = b[p]; p += 1; ln = (ln << 7) | (x & 0x7F)
            if not x & 0x80:
                break
        return tag, p, ln
    tag, p, ln = rd_desc(p)                     # ES_Descriptor
    if tag != 3: return None
    flags = b[p + 2]; p += 3
    if flags & 0x80: p += 2
    if flags & 0x40: p += 1 + b[p]
    if flags & 0x20: p += 2
    tag, p, ln = rd_desc(p)                     # DecoderConfig
    if tag != 4: return None
    p += 13
    tag, p, ln = rd_desc(p)                     # DecSpecificInfo
    if tag != 5: return None
    return b[p:p + ln]


def pcm_ffmpeg_fmt(info):
    fmt, bits = info["fmt"], info["bits"]
    if fmt == "sowt":
        return {8: "u8", 16: "s16le", 24: "s24le", 32: "s32le"}[bits]
    if fmt == "twos":
        return {8: "s8", 16: "s16be", 24: "s24be", 32: "s32be"}[bits]
    if fmt == "in24": return "s24be"
    if fmt == "in32": return "s32be"
    if fmt == "fl32": return "f32be"
    if fmt == "lpcm":
        fl = info.get("flags", 0); big = bool(fl & 2); flt = bool(fl & 1)
        b = info["bits"]
        return ("f" if flt else "s") + str(b) + ("be" if big else "le")
    if fmt == "ipcm":
        le = bool(info.get("pcmC_flags", 0) & 1)
        return f"s{info['bits']}" + ("le" if le else "be")
    return None


def chunk_byte_sizes(tr, info):
    spc = samples_per_chunk(tr)
    sizes = []
    idx = 0
    for n in spc:
        if tr["sizes"] is not None:
            sizes.append(sum(tr["sizes"][idx:idx + n]))
        else:
            fs = tr["fixed_size"]
            if fs == 1 and info.get("fmt") != "mp4a":  # QuickTime: one "sample" = one PCM frame
                bpf = info.get("bytes_per_frame") or info["channels"] * info["bits"] // 8
                sizes.append(n * bpf)
            else:
                sizes.append(n * fs)
        idx += n
    return sizes, spc


def coalesce(ranges, max_gap=32 * 1024, max_len=8 * 1024 * 1024):
    """Merge (offset,len) ranges that are close, to cut request count."""
    out = []
    for off, ln in sorted(ranges):
        if out and off - (out[-1][0] + out[-1][1]) <= max_gap and (off + ln - out[-1][0]) <= max_len:
            o0, l0 = out[-1]
            out[-1] = (o0, max(l0, off + ln - o0))
        else:
            out.append((off, ln))
    return out


def fetch_ranges(src, ranges, workers):
    """ranges: list of (off,len) needed. Returns dict off->bytes for each needed range."""
    if hasattr(src, "stream_collect"):
        return src.stream_collect(ranges)
    merged = coalesce(ranges)
    got = {}
    def job(r):
        return r, src.read(*r)
    with ThreadPoolExecutor(workers) as ex:
        for (mo, ml), data in ex.map(job, merged):
            got[mo] = data
    # slice back to the original ranges
    res = {}
    mi = 0
    keys = sorted(got)
    for off, ln in sorted(ranges):
        while not (keys[mi] <= off < keys[mi] + len(got[keys[mi]])):
            mi += 1
        base = keys[mi]
        res[off] = got[base][off - base: off - base + ln]
    return res


def adts_header(asc, frame_len):
    obj = (asc[0] >> 3) & 0x1F
    sfi = ((asc[0] & 0x07) << 1) | (asc[1] >> 7)
    ch = (asc[1] >> 3) & 0x0F
    L = frame_len + 7
    prof = max(obj - 1, 0)
    return bytes([0xFF, 0xF1, (prof << 6) | (sfi << 2) | (ch >> 2),
                  ((ch & 3) << 6) | (L >> 11), (L >> 3) & 0xFF, ((L & 7) << 5) | 0x1F, 0xFC])


def extract_audio(src, buf, tr, out_dir, workers):
    info = audio_format(buf, tr)
    sizes, spc = chunk_byte_sizes(tr, info)
    ranges = list(zip(tr["chunks"], sizes))
    data = fetch_ranges(src, ranges, workers)
    raw_path = os.path.join(out_dir, "audio.raw")
    if info["fmt"] == "mp4a":
        if not info.get("asc"):
            raise RuntimeError("AAC without esds")
        raw_path = os.path.join(out_dir, "audio.aac")
        with open(raw_path, "wb") as f:
            idx = 0
            for (off, _), n in zip(ranges, spc):
                blob = data[off]; p = 0
                for k in range(n):
                    s = tr["sizes"][idx + k] if tr["sizes"] is not None else tr["fixed_size"]
                    f.write(adts_header(info["asc"], s)); f.write(blob[p:p + s]); p += s
                idx += n
        in_args = ["-f", "aac", "-i", raw_path]
    else:
        pf = pcm_ffmpeg_fmt(info)
        if not pf:
            raise RuntimeError(f"unsupported audio format {info['fmt']}")
        with open(raw_path, "wb") as f:
            for off, _ in ranges:
                f.write(data[off])
        in_args = ["-f", pf, "-ar", str(info["rate"]), "-ac", str(info["channels"]), "-i", raw_path]
    out16 = os.path.join(out_dir, "audio_16k.flac")
    subprocess.run(["ffmpeg", "-v", "error", "-y", *in_args, "-ac", "1", "-ar", "16000", out16], check=True)
    os.remove(raw_path)
    info.pop("asc", None)
    return info, out16


# ---------------------------------------------------------------- video keyframes
def video_param_sets(buf, tr):
    es, ee = tr["stsd_entry"]
    ext = es + 8 + 70  # VisualSampleEntry fixed part
    for t, cs, ce in iter_boxes(buf, ext, ee):
        b = buf[cs:ce]
        if t == b"avcC":
            nl = (b[4] & 3) + 1; p = 5; sets = []
            nsps = b[p] & 0x1F; p += 1
            for _ in range(nsps):
                ln = struct.unpack(">H", b[p:p + 2])[0]; sets.append(b[p + 2:p + 2 + ln]); p += 2 + ln
            npps = b[p]; p += 1
            for _ in range(npps):
                ln = struct.unpack(">H", b[p:p + 2])[0]; sets.append(b[p + 2:p + 2 + ln]); p += 2 + ln
            return "h264", nl, sets
        if t == b"hvcC":
            nl = (b[21] & 3) + 1; narr = b[22]; p = 23; sets = []
            for _ in range(narr):
                p += 1; n = struct.unpack(">H", b[p:p + 2])[0]; p += 2
                for _ in range(n):
                    ln = struct.unpack(">H", b[p:p + 2])[0]; sets.append(b[p + 2:p + 2 + ln]); p += 2 + ln
            return "hevc", nl, sets
    return None, None, None


def sample_table(tr):
    """offsets, sizes, decode times for every sample."""
    spc = samples_per_chunk(tr)
    offs, sizes = [], []
    idx = 0
    for c, n in zip(tr["chunks"], spc):
        p = c
        for k in range(n):
            s = tr["sizes"][idx] if tr["sizes"] is not None else tr["fixed_size"]
            offs.append(p); sizes.append(s); p += s; idx += 1
    times = []; t = 0
    for cnt, d in tr["stts"]:
        for _ in range(cnt):
            times.append(t); t += d
    return offs, sizes, times


def frame_picks(tr, every_s):
    offs, sizes, times = sample_table(tr)
    sync = [i - 1 for i in tr["stss"]] if tr["stss"] else list(range(len(offs)))
    ts = tr["timescale"]
    picks, next_t = [], 0.0
    for i in sync:
        if i < len(times) and times[i] / ts >= next_t:
            picks.append(i); next_t = times[i] / ts + every_s
    return [(offs[i], sizes[i]) for i in picks]


def extract_frames(src, buf, tr, out_dir, every_s, workers):
    codec, nl, sets = video_param_sets(buf, tr)
    if not codec:
        return []
    offs, sizes, times = sample_table(tr)
    sync = [i - 1 for i in tr["stss"]] if tr["stss"] else list(range(len(offs)))
    ts = tr["timescale"]
    picks, next_t = [], 0.0
    for i in sync:
        if i < len(times) and times[i] / ts >= next_t:
            picks.append(i); next_t = times[i] / ts + every_s
    data = fetch_ranges(src, [(offs[i], sizes[i]) for i in picks], workers)
    os.makedirs(os.path.join(out_dir, "frames"), exist_ok=True)
    made = []
    for i in picks:
        blob = data[offs[i]]; p = 0; annexb = b"".join(b"\x00\x00\x00\x01" + s for s in sets)
        while p + nl <= len(blob):
            ln = int.from_bytes(blob[p:p + nl], "big"); p += nl
            annexb += b"\x00\x00\x00\x01" + blob[p:p + ln]; p += ln
        sec = times[i] / ts
        tmp = os.path.join(out_dir, "frames", "tmp." + codec)
        with open(tmp, "wb") as f:
            f.write(annexb)
        name = os.path.join(out_dir, "frames", f"t{int(sec // 3600):02d}h{int(sec % 3600 // 60):02d}m{int(sec % 60):02d}s.jpg")
        r = subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", codec, "-i", tmp, "-frames:v", "1",
                            "-vf", "scale=480:-2", "-q:v", "5", name])
        if r.returncode == 0:
            made.append(os.path.basename(name))
        os.remove(tmp)
    return made


# ---------------------------------------------------------------- main
def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dbx-path"); ap.add_argument("--root-ns"); ap.add_argument("--url")
    ap.add_argument("--links", nargs="+", help="3 single-use download links of the SAME file")
    ap.add_argument("--out", required=True)
    ap.add_argument("--frame-every", type=float, default=60)
    ap.add_argument("--workers", type=int, default=8)
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    t0 = time.time()
    if a.links:
        src = LinkSource(a.links)
    elif a.dbx_path:
        src = DropboxSource(a.dbx_path, a.root_ns)
    else:
        src = HttpSource(a.url)
    moff, msize = find_top_level(src)
    buf = src.read(moff, msize)
    moov_s, moov_e = 8 if struct.unpack(">I", buf[:4])[0] != 1 else 16, len(buf)
    # creation time from mvhd
    mvhd = child(buf, moov_s, moov_e, b"mvhd")
    v = buf[mvhd[0]]
    ctime = struct.unpack(">Q" if v == 1 else ">I", buf[mvhd[0] + 4:mvhd[0] + (12 if v == 1 else 8)])[0]
    created = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(ctime - 2082844800)) if ctime else None
    tracks = [parse_track(buf, cs, ce) for t, cs, ce in iter_boxes(buf, moov_s, moov_e) if t == b"trak"]
    tracks = [t for t in tracks if t]
    aud = [t for t in tracks if t["handler"] == "soun"]
    vid = [t for t in tracks if t["handler"] == "vide"]
    meta = {"source": a.dbx_path or a.url, "size": src.size, "created_utc": created, "tracks": []}
    for t in tracks:
        meta["tracks"].append({"handler": t["handler"], "fmt": t["fmt"],
                               "duration_s": round(t["duration"] / t["timescale"], 2)})
    if isinstance(src, LinkSource):  # one full pass for audio + frames together
        need = []
        if aud:
            ai = audio_format(buf, aud[0]); sz, _ = chunk_byte_sizes(aud[0], ai)
            need += list(zip(aud[0]["chunks"], sz))
        if vid and a.frame_every > 0 and video_param_sets(buf, vid[0])[0]:
            need += frame_picks(vid[0], a.frame_every)
        src.pre = src.stream_collect(need)
    if aud:
        info, path = extract_audio(src, buf, aud[0], a.out, a.workers)
        meta["audio"] = {**info, "file": os.path.basename(path)}
    if vid and a.frame_every > 0:
        meta["frames"] = extract_frames(src, buf, vid[0], a.out, a.frame_every, a.workers)
    meta["bytes_downloaded"] = src.bytes_read
    meta["download_share_pct"] = round(100 * src.bytes_read / src.size, 2)
    meta["seconds"] = round(time.time() - t0, 1)
    if getattr(src, "meta", None):
        meta["dropbox"] = {k: src.meta.get(k) for k in ("id", "path_display", "client_modified", "content_hash", "media_info")}
    with open(os.path.join(a.out, "meta.json"), "w") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print(json.dumps({k: meta[k] for k in ("size", "bytes_downloaded", "download_share_pct", "seconds")}))


if __name__ == "__main__":
    main()
