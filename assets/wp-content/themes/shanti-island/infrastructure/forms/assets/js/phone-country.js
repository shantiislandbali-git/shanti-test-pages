/**
 * Shanti — phone country-code select for site forms.
 *
 * Enhances every Elementor form that has a `phone_country_code` select (outside the
 * WooCommerce checkout, which checkout.js owns):
 *   - moves the select into the phone field's row: [flag ⌄] +62 [number…];
 *   - shows the selected country's flag and dial code; "@" when the combined
 *     "email or WhatsApp" field is in email mode (select value "@");
 *   - switches the mobile keyboard (inputmode tel / email) with the mode;
 *   - on a combined field left in email mode, shows a hint when the typed value
 *     looks like a phone number without a country code;
 *   - preselects the country from the device time zone when the select starts
 *     empty (phone-only forms). The page HTML is cached, so the guess is made in
 *     the browser rather than from the request's IP.
 *
 * The row takes over the input's own look: its borders, radius, background, text
 * colour and font are read from the input's computed style and applied to the row,
 * and the input itself goes borderless (.shanti-phone-input). So an underlined
 * field keeps one underline running under flag, prefix and number, in the form's
 * own colours. Re-read on resize, since Elementor styles differ per breakpoint.
 *
 * Display only: the value the user typed is submitted untouched and the server
 * composes E.164 (Shanti\Forms\PhoneNumber, via integrations/normalize.php).
 *
 * Config (window.ShantiPhoneCountry, localised by Shanti\Forms\PhoneAssets):
 *   dialCodes     ISO-2 → "+NN"
 *   emailMode     select value meaning "email" ("@")
 *   phoneFields   Elementor field IDs holding a phone
 *   contactFields Elementor field IDs holding an email or a phone
 *   hint          hint text for a phone typed in email mode
 */
(function () {
	'use strict';

	const cfg = function () {
		return window.ShantiPhoneCountry || {};
	};

	// IANA time zone → ISO-2 country (tzdata zone.tab plus the legacy aliases some
	// browsers still report, e.g. Asia/Calcutta), limited to countries with a dial code.
	const TZ_COUNTRY = {
		'Africa/Abidjan':'CI', 'Africa/Accra':'GH', 'Africa/Addis_Ababa':'ET',
		'Africa/Algiers':'DZ', 'Africa/Asmara':'ER', 'Africa/Asmera':'ER',
		'Africa/Bamako':'ML', 'Africa/Bangui':'CF', 'Africa/Banjul':'GM', 'Africa/Bissau':'GW',
		'Africa/Blantyre':'MW', 'Africa/Brazzaville':'CG', 'Africa/Bujumbura':'BI',
		'Africa/Cairo':'EG', 'Africa/Casablanca':'MA', 'Africa/Ceuta':'ES',
		'Africa/Conakry':'GN', 'Africa/Dakar':'SN', 'Africa/Dar_es_Salaam':'TZ',
		'Africa/Djibouti':'DJ', 'Africa/Douala':'CM', 'Africa/El_Aaiun':'EH',
		'Africa/Freetown':'SL', 'Africa/Gaborone':'BW', 'Africa/Harare':'ZW',
		'Africa/Johannesburg':'ZA', 'Africa/Juba':'SS', 'Africa/Kampala':'UG',
		'Africa/Khartoum':'SD', 'Africa/Kigali':'RW', 'Africa/Kinshasa':'CD',
		'Africa/Lagos':'NG', 'Africa/Libreville':'GA', 'Africa/Lome':'TG',
		'Africa/Luanda':'AO', 'Africa/Lubumbashi':'CD', 'Africa/Lusaka':'ZM',
		'Africa/Malabo':'GQ', 'Africa/Maputo':'MZ', 'Africa/Maseru':'LS',
		'Africa/Mbabane':'SZ', 'Africa/Mogadishu':'SO', 'Africa/Monrovia':'LR',
		'Africa/Nairobi':'KE', 'Africa/Ndjamena':'TD', 'Africa/Niamey':'NE',
		'Africa/Nouakchott':'MR', 'Africa/Ouagadougou':'BF', 'Africa/Porto-Novo':'BJ',
		'Africa/Sao_Tome':'ST', 'Africa/Timbuktu':'ML', 'Africa/Tripoli':'LY',
		'Africa/Tunis':'TN', 'Africa/Windhoek':'NA', 'America/Adak':'US',
		'America/Anchorage':'US', 'America/Anguilla':'AI', 'America/Antigua':'AG',
		'America/Araguaina':'BR', 'America/Argentina/Buenos_Aires':'AR',
		'America/Argentina/Catamarca':'AR', 'America/Argentina/ComodRivadavia':'AR',
		'America/Argentina/Cordoba':'AR', 'America/Argentina/Jujuy':'AR',
		'America/Argentina/La_Rioja':'AR', 'America/Argentina/Mendoza':'AR',
		'America/Argentina/Rio_Gallegos':'AR', 'America/Argentina/Salta':'AR',
		'America/Argentina/San_Juan':'AR', 'America/Argentina/San_Luis':'AR',
		'America/Argentina/Tucuman':'AR', 'America/Argentina/Ushuaia':'AR',
		'America/Aruba':'AW', 'America/Asuncion':'PY', 'America/Atikokan':'CA',
		'America/Atka':'US', 'America/Bahia':'BR', 'America/Bahia_Banderas':'MX',
		'America/Barbados':'BB', 'America/Belem':'BR', 'America/Belize':'BZ',
		'America/Blanc-Sablon':'CA', 'America/Boa_Vista':'BR', 'America/Bogota':'CO',
		'America/Boise':'US', 'America/Buenos_Aires':'AR', 'America/Cambridge_Bay':'CA',
		'America/Campo_Grande':'BR', 'America/Cancun':'MX', 'America/Caracas':'VE',
		'America/Catamarca':'AR', 'America/Cayenne':'GF', 'America/Cayman':'KY',
		'America/Chicago':'US', 'America/Chihuahua':'MX', 'America/Ciudad_Juarez':'MX',
		'America/Coral_Harbour':'CA', 'America/Cordoba':'AR', 'America/Costa_Rica':'CR',
		'America/Coyhaique':'CL', 'America/Creston':'CA', 'America/Cuiaba':'BR',
		'America/Curacao':'CW', 'America/Danmarkshavn':'GL', 'America/Dawson':'CA',
		'America/Dawson_Creek':'CA', 'America/Denver':'US', 'America/Detroit':'US',
		'America/Dominica':'DM', 'America/Edmonton':'CA', 'America/Eirunepe':'BR',
		'America/El_Salvador':'SV', 'America/Ensenada':'MX', 'America/Fort_Nelson':'CA',
		'America/Fort_Wayne':'US', 'America/Fortaleza':'BR', 'America/Glace_Bay':'CA',
		'America/Godthab':'GL', 'America/Goose_Bay':'CA', 'America/Grand_Turk':'TC',
		'America/Grenada':'GD', 'America/Guadeloupe':'GP', 'America/Guatemala':'GT',
		'America/Guayaquil':'EC', 'America/Guyana':'GY', 'America/Halifax':'CA',
		'America/Havana':'CU', 'America/Hermosillo':'MX', 'America/Indiana/Indianapolis':'US',
		'America/Indiana/Knox':'US', 'America/Indiana/Marengo':'US',
		'America/Indiana/Petersburg':'US', 'America/Indiana/Tell_City':'US',
		'America/Indiana/Vevay':'US', 'America/Indiana/Vincennes':'US',
		'America/Indiana/Winamac':'US', 'America/Indianapolis':'US', 'America/Inuvik':'CA',
		'America/Iqaluit':'CA', 'America/Jamaica':'JM', 'America/Jujuy':'AR',
		'America/Juneau':'US', 'America/Kentucky/Louisville':'US',
		'America/Kentucky/Monticello':'US', 'America/Knox_IN':'US', 'America/Kralendijk':'BQ',
		'America/La_Paz':'BO', 'America/Lima':'PE', 'America/Los_Angeles':'US',
		'America/Louisville':'US', 'America/Lower_Princes':'SX', 'America/Maceio':'BR',
		'America/Managua':'NI', 'America/Manaus':'BR', 'America/Marigot':'MF',
		'America/Martinique':'MQ', 'America/Matamoros':'MX', 'America/Mazatlan':'MX',
		'America/Mendoza':'AR', 'America/Menominee':'US', 'America/Merida':'MX',
		'America/Metlakatla':'US', 'America/Mexico_City':'MX', 'America/Miquelon':'PM',
		'America/Moncton':'CA', 'America/Monterrey':'MX', 'America/Montevideo':'UY',
		'America/Montreal':'CA', 'America/Montserrat':'MS', 'America/Nassau':'BS',
		'America/New_York':'US', 'America/Nipigon':'CA', 'America/Nome':'US',
		'America/Noronha':'BR', 'America/North_Dakota/Beulah':'US',
		'America/North_Dakota/Center':'US', 'America/North_Dakota/New_Salem':'US',
		'America/Nuuk':'GL', 'America/Ojinaga':'MX', 'America/Panama':'PA',
		'America/Pangnirtung':'CA', 'America/Paramaribo':'SR', 'America/Phoenix':'US',
		'America/Port-au-Prince':'HT', 'America/Port_of_Spain':'TT', 'America/Porto_Acre':'BR',
		'America/Porto_Velho':'BR', 'America/Puerto_Rico':'PR', 'America/Punta_Arenas':'CL',
		'America/Rainy_River':'CA', 'America/Rankin_Inlet':'CA', 'America/Recife':'BR',
		'America/Regina':'CA', 'America/Resolute':'CA', 'America/Rio_Branco':'BR',
		'America/Rosario':'AR', 'America/Santa_Isabel':'MX', 'America/Santarem':'BR',
		'America/Santiago':'CL', 'America/Santo_Domingo':'DO', 'America/Sao_Paulo':'BR',
		'America/Scoresbysund':'GL', 'America/Shiprock':'US', 'America/Sitka':'US',
		'America/St_Barthelemy':'BL', 'America/St_Johns':'CA', 'America/St_Kitts':'KN',
		'America/St_Lucia':'LC', 'America/St_Thomas':'VI', 'America/St_Vincent':'VC',
		'America/Swift_Current':'CA', 'America/Tegucigalpa':'HN', 'America/Thule':'GL',
		'America/Thunder_Bay':'CA', 'America/Tijuana':'MX', 'America/Toronto':'CA',
		'America/Tortola':'VG', 'America/Vancouver':'CA', 'America/Virgin':'VI',
		'America/Whitehorse':'CA', 'America/Winnipeg':'CA', 'America/Yakutat':'US',
		'America/Yellowknife':'CA', 'Antarctica/Macquarie':'AU', 'Arctic/Longyearbyen':'SJ',
		'Asia/Aden':'YE', 'Asia/Almaty':'KZ', 'Asia/Amman':'JO', 'Asia/Anadyr':'RU',
		'Asia/Aqtau':'KZ', 'Asia/Aqtobe':'KZ', 'Asia/Ashgabat':'TM', 'Asia/Ashkhabad':'TM',
		'Asia/Atyrau':'KZ', 'Asia/Baghdad':'IQ', 'Asia/Bahrain':'BH', 'Asia/Baku':'AZ',
		'Asia/Bangkok':'TH', 'Asia/Barnaul':'RU', 'Asia/Beirut':'LB', 'Asia/Bishkek':'KG',
		'Asia/Brunei':'BN', 'Asia/Calcutta':'IN', 'Asia/Chita':'RU', 'Asia/Choibalsan':'MN',
		'Asia/Chongqing':'CN', 'Asia/Chungking':'CN', 'Asia/Colombo':'LK', 'Asia/Dacca':'BD',
		'Asia/Damascus':'SY', 'Asia/Dhaka':'BD', 'Asia/Dili':'TL', 'Asia/Dubai':'AE',
		'Asia/Dushanbe':'TJ', 'Asia/Famagusta':'CY', 'Asia/Gaza':'PS', 'Asia/Harbin':'CN',
		'Asia/Hebron':'PS', 'Asia/Ho_Chi_Minh':'VN', 'Asia/Hong_Kong':'HK', 'Asia/Hovd':'MN',
		'Asia/Irkutsk':'RU', 'Asia/Istanbul':'TR', 'Asia/Jakarta':'ID', 'Asia/Jayapura':'ID',
		'Asia/Jerusalem':'IL', 'Asia/Kabul':'AF', 'Asia/Kamchatka':'RU', 'Asia/Karachi':'PK',
		'Asia/Kashgar':'CN', 'Asia/Kathmandu':'NP', 'Asia/Katmandu':'NP', 'Asia/Khandyga':'RU',
		'Asia/Kolkata':'IN', 'Asia/Krasnoyarsk':'RU', 'Asia/Kuala_Lumpur':'MY',
		'Asia/Kuching':'MY', 'Asia/Kuwait':'KW', 'Asia/Macao':'MO', 'Asia/Macau':'MO',
		'Asia/Magadan':'RU', 'Asia/Makassar':'ID', 'Asia/Manila':'PH', 'Asia/Muscat':'OM',
		'Asia/Nicosia':'CY', 'Asia/Novokuznetsk':'RU', 'Asia/Novosibirsk':'RU',
		'Asia/Omsk':'RU', 'Asia/Oral':'KZ', 'Asia/Phnom_Penh':'KH', 'Asia/Pontianak':'ID',
		'Asia/Pyongyang':'KP', 'Asia/Qatar':'QA', 'Asia/Qostanay':'KZ', 'Asia/Qyzylorda':'KZ',
		'Asia/Rangoon':'MM', 'Asia/Riyadh':'SA', 'Asia/Saigon':'VN', 'Asia/Sakhalin':'RU',
		'Asia/Samarkand':'UZ', 'Asia/Seoul':'KR', 'Asia/Shanghai':'CN', 'Asia/Singapore':'SG',
		'Asia/Srednekolymsk':'RU', 'Asia/Taipei':'TW', 'Asia/Tashkent':'UZ',
		'Asia/Tbilisi':'GE', 'Asia/Tehran':'IR', 'Asia/Tel_Aviv':'IL', 'Asia/Thimbu':'BT',
		'Asia/Thimphu':'BT', 'Asia/Tokyo':'JP', 'Asia/Tomsk':'RU', 'Asia/Ujung_Pandang':'ID',
		'Asia/Ulaanbaatar':'MN', 'Asia/Ulan_Bator':'MN', 'Asia/Urumqi':'CN',
		'Asia/Ust-Nera':'RU', 'Asia/Vientiane':'LA', 'Asia/Vladivostok':'RU',
		'Asia/Yakutsk':'RU', 'Asia/Yangon':'MM', 'Asia/Yekaterinburg':'RU',
		'Asia/Yerevan':'AM', 'Atlantic/Azores':'PT', 'Atlantic/Bermuda':'BM',
		'Atlantic/Canary':'ES', 'Atlantic/Cape_Verde':'CV', 'Atlantic/Faeroe':'FO',
		'Atlantic/Faroe':'FO', 'Atlantic/Jan_Mayen':'NO', 'Atlantic/Madeira':'PT',
		'Atlantic/Reykjavik':'IS', 'Atlantic/St_Helena':'SH', 'Atlantic/Stanley':'FK',
		'Australia/ACT':'AU', 'Australia/Adelaide':'AU', 'Australia/Brisbane':'AU',
		'Australia/Broken_Hill':'AU', 'Australia/Canberra':'AU', 'Australia/Currie':'AU',
		'Australia/Darwin':'AU', 'Australia/Eucla':'AU', 'Australia/Hobart':'AU',
		'Australia/LHI':'AU', 'Australia/Lindeman':'AU', 'Australia/Lord_Howe':'AU',
		'Australia/Melbourne':'AU', 'Australia/NSW':'AU', 'Australia/North':'AU',
		'Australia/Perth':'AU', 'Australia/Queensland':'AU', 'Australia/South':'AU',
		'Australia/Sydney':'AU', 'Australia/Tasmania':'AU', 'Australia/Victoria':'AU',
		'Australia/West':'AU', 'Australia/Yancowinna':'AU', 'Brazil/Acre':'BR',
		'Brazil/DeNoronha':'BR', 'Brazil/East':'BR', 'Brazil/West':'BR',
		'Canada/Atlantic':'CA', 'Canada/Central':'CA', 'Canada/Eastern':'CA',
		'Canada/Mountain':'CA', 'Canada/Newfoundland':'CA', 'Canada/Pacific':'CA',
		'Canada/Saskatchewan':'CA', 'Canada/Yukon':'CA', 'Chile/Continental':'CL',
		'Chile/EasterIsland':'CL', 'Europe/Amsterdam':'NL', 'Europe/Andorra':'AD',
		'Europe/Astrakhan':'RU', 'Europe/Athens':'GR', 'Europe/Belfast':'GB',
		'Europe/Belgrade':'RS', 'Europe/Berlin':'DE', 'Europe/Bratislava':'SK',
		'Europe/Brussels':'BE', 'Europe/Bucharest':'RO', 'Europe/Budapest':'HU',
		'Europe/Busingen':'DE', 'Europe/Chisinau':'MD', 'Europe/Copenhagen':'DK',
		'Europe/Dublin':'IE', 'Europe/Gibraltar':'GI', 'Europe/Guernsey':'GG',
		'Europe/Helsinki':'FI', 'Europe/Isle_of_Man':'IM', 'Europe/Istanbul':'TR',
		'Europe/Jersey':'JE', 'Europe/Kaliningrad':'RU', 'Europe/Kiev':'UA',
		'Europe/Kirov':'RU', 'Europe/Kyiv':'UA', 'Europe/Lisbon':'PT', 'Europe/Ljubljana':'SI',
		'Europe/London':'GB', 'Europe/Luxembourg':'LU', 'Europe/Madrid':'ES',
		'Europe/Malta':'MT', 'Europe/Mariehamn':'AX', 'Europe/Minsk':'BY',
		'Europe/Monaco':'MC', 'Europe/Moscow':'RU', 'Europe/Nicosia':'CY', 'Europe/Oslo':'NO',
		'Europe/Paris':'FR', 'Europe/Podgorica':'ME', 'Europe/Prague':'CZ', 'Europe/Riga':'LV',
		'Europe/Rome':'IT', 'Europe/Samara':'RU', 'Europe/San_Marino':'SM',
		'Europe/Sarajevo':'BA', 'Europe/Saratov':'RU', 'Europe/Simferopol':'UA',
		'Europe/Skopje':'MK', 'Europe/Sofia':'BG', 'Europe/Stockholm':'SE',
		'Europe/Tallinn':'EE', 'Europe/Tirane':'AL', 'Europe/Tiraspol':'MD',
		'Europe/Ulyanovsk':'RU', 'Europe/Uzhgorod':'UA', 'Europe/Vaduz':'LI',
		'Europe/Vatican':'VA', 'Europe/Vienna':'AT', 'Europe/Vilnius':'LT',
		'Europe/Volgograd':'RU', 'Europe/Warsaw':'PL', 'Europe/Zagreb':'HR',
		'Europe/Zaporozhye':'UA', 'Europe/Zurich':'CH', 'Indian/Antananarivo':'MG',
		'Indian/Chagos':'IO', 'Indian/Christmas':'CX', 'Indian/Cocos':'CC',
		'Indian/Comoro':'KM', 'Indian/Mahe':'SC', 'Indian/Maldives':'MV',
		'Indian/Mauritius':'MU', 'Indian/Mayotte':'YT', 'Indian/Reunion':'RE',
		'Mexico/BajaNorte':'MX', 'Mexico/BajaSur':'MX', 'Mexico/General':'MX',
		'Pacific/Apia':'WS', 'Pacific/Auckland':'NZ', 'Pacific/Bougainville':'PG',
		'Pacific/Chatham':'NZ', 'Pacific/Chuuk':'FM', 'Pacific/Easter':'CL',
		'Pacific/Efate':'VU', 'Pacific/Enderbury':'KI', 'Pacific/Fakaofo':'TK',
		'Pacific/Fiji':'FJ', 'Pacific/Funafuti':'TV', 'Pacific/Galapagos':'EC',
		'Pacific/Gambier':'PF', 'Pacific/Guadalcanal':'SB', 'Pacific/Guam':'GU',
		'Pacific/Honolulu':'US', 'Pacific/Johnston':'US', 'Pacific/Kanton':'KI',
		'Pacific/Kiritimati':'KI', 'Pacific/Kosrae':'FM', 'Pacific/Kwajalein':'MH',
		'Pacific/Majuro':'MH', 'Pacific/Marquesas':'PF', 'Pacific/Nauru':'NR',
		'Pacific/Niue':'NU', 'Pacific/Norfolk':'NF', 'Pacific/Noumea':'NC',
		'Pacific/Pago_Pago':'AS', 'Pacific/Palau':'PW', 'Pacific/Pohnpei':'FM',
		'Pacific/Ponape':'FM', 'Pacific/Port_Moresby':'PG', 'Pacific/Rarotonga':'CK',
		'Pacific/Saipan':'MP', 'Pacific/Samoa':'AS', 'Pacific/Tahiti':'PF',
		'Pacific/Tarawa':'KI', 'Pacific/Tongatapu':'TO', 'Pacific/Truk':'FM',
		'Pacific/Wallis':'WF', 'Pacific/Yap':'FM', 'US/Alaska':'US', 'US/Aleutian':'US',
		'US/Arizona':'US', 'US/Central':'US', 'US/East-Indiana':'US', 'US/Eastern':'US',
		'US/Hawaii':'US', 'US/Indiana-Starke':'US', 'US/Michigan':'US', 'US/Mountain':'US',
		'US/Pacific':'US', 'US/Samoa':'AS'
	};

	// Emoji flag from an ISO-2 code (regional indicators A–Z). Empty for unknown.
	function flagEmoji(iso2) {
		if (!iso2 || iso2.length !== 2) { return ''; }
		const A = 0x1F1E6;
		const a = iso2.toUpperCase().charCodeAt(0) - 65;
		const b = iso2.toUpperCase().charCodeAt(1) - 65;
		if (a < 0 || a > 25 || b < 0 || b > 25) { return ''; }
		return String.fromCodePoint(A + a) + String.fromCodePoint(A + b);
	}

	function detectCountry() {
		try {
			const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
			return (tz && TZ_COUNTRY[tz]) || '';
		} catch (e) {
			return '';
		}
	}

	// Input styles the row adopts (see the header). Longhands, so each reads cleanly.
	const ADOPTED = [
		'borderTopWidth', 'borderTopStyle', 'borderTopColor',
		'borderRightWidth', 'borderRightStyle', 'borderRightColor',
		'borderBottomWidth', 'borderBottomStyle', 'borderBottomColor',
		'borderLeftWidth', 'borderLeftStyle', 'borderLeftColor',
		'borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomRightRadius', 'borderBottomLeftRadius',
		'backgroundColor', 'paddingLeft',
		'color', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing'
	];

	// Enhanced rows, re-synced on resize.
	const rows = [];

	// Copy the input's look onto the row. The input's .shanti-phone-input class
	// (borderless, transparent) is lifted while reading so the original is measured.
	function adoptInputStyle(entry) {
		const input = entry.input;
		input.classList.remove('shanti-phone-input');
		const cs = window.getComputedStyle(input);
		ADOPTED.forEach(function (prop) {
			entry.row.style[prop] = cs[prop] || '';
		});
		if (entry.hint) {
			entry.hint.style.color = cs.color || '';
			entry.hint.style.fontFamily = cs.fontFamily || '';
		}
		input.classList.add('shanti-phone-input');
	}

	function fieldInput(form, ids) {
		for (let i = 0; i < ids.length; i++) {
			const el = form.querySelector('[name="form_fields[' + ids[i] + ']"]');
			if (el) { return el; }
		}
		return null;
	}

	// A national-looking number: digits and separators only, no "@", and no
	// international prefix ("+" / "00" numbers are complete without a country).
	function looksLikeNationalPhone(value) {
		const v = String(value || '').trim();
		if (!v || v.indexOf('@') !== -1) { return false; }
		if (v.charAt(0) === '+' || v.indexOf('00') === 0) { return false; }
		return /^[\d\s().\-/]{4,}$/.test(v);
	}

	function enhance(select) {
		if (select.dataset.shantiPhone || select.dataset.siMoved) { return; }
		const form = select.closest('form');
		if (!form || form.closest('.si-checkout-form')) { return; }

		const c = cfg();
		const dialCodes = c.dialCodes || {};
		if (Object.keys(dialCodes).length === 0) { return; }

		const contactIds = c.contactFields || [];
		const input = fieldInput(form, (c.phoneFields || []).concat(contactIds))
			|| form.querySelector('input[type="tel"]');
		if (!input || !input.parentNode) { return; }

		const emailMode = c.emailMode || '@';
		const isContact = contactIds.some(function (id) {
			return input.name === 'form_fields[' + id + ']';
		});

		select.dataset.shantiPhone = '1';

		// Row: [flag + transparent native select] [dial text] [input]. The flag lives
		// in a <span> because Safari does not render emoji inside native <option>s.
		const row = document.createElement('span');
		row.className = 'shanti-phone-row';
		input.parentNode.insertBefore(row, input);

		const country = document.createElement('span');
		country.className = 'shanti-phone-country';
		const flag = document.createElement('span');
		flag.className = 'shanti-phone-flag';
		flag.setAttribute('aria-hidden', 'true');
		country.appendChild(flag);
		country.appendChild(select);

		const dial = document.createElement('span');
		dial.className = 'shanti-phone-dial';
		dial.setAttribute('aria-hidden', 'true');

		row.appendChild(country);
		row.appendChild(dial);
		row.appendChild(input);

		let hint = null;
		if (isContact) {
			hint = document.createElement('span');
			hint.className = 'shanti-phone-hint';
			hint.setAttribute('aria-live', 'polite');
			hint.hidden = true;
			hint.textContent = c.hint || '';
			row.parentNode.insertBefore(hint, row.nextSibling);
		}

		if (!select.getAttribute('aria-label')) {
			select.setAttribute('aria-label', 'Country code');
		}
		// Hides the select's original (now empty) field group; see phone-country.css.
		form.classList.add('shanti-phone-enhanced');

		const entry = { input: input, row: row, hint: hint };
		rows.push(entry);
		adoptInputStyle(entry);

		const refresh = function () {
			const value = select.value;
			const isEmail = value === emailMode;
			const code = dialCodes[value] || '';
			flag.textContent = isEmail ? '@' : (code ? flagEmoji(value) : '');
			flag.classList.toggle('shanti-phone-flag--email', isEmail);
			dial.textContent = code;
			input.setAttribute('inputmode', isEmail ? 'email' : 'tel');
			if (hint) {
				hint.hidden = !(isEmail && looksLikeNationalPhone(input.value));
			}
		};

		const preselect = function () {
			if (select.value) { return; } // "@" default or a country already chosen.
			const iso = detectCountry();
			if (!iso || !dialCodes[iso]) { return; }
			const has = Array.prototype.some.call(select.options, function (o) { return o.value === iso; });
			if (has) { select.value = iso; }
		};

		select.addEventListener('change', refresh);
		input.addEventListener('input', refresh);
		// Elementor resets the form after a successful submit; restore the display.
		form.addEventListener('reset', function () {
			setTimeout(function () { preselect(); refresh(); }, 0);
		});

		preselect();
		refresh();
	}

	function scan() {
		document.querySelectorAll('select[name="form_fields[phone_country_code]"]').forEach(enhance);
	}

	let resizeTimer = 0;
	window.addEventListener('resize', function () {
		clearTimeout(resizeTimer);
		resizeTimer = setTimeout(function () { rows.forEach(adoptInputStyle); }, 150);
	});

	window.ShantiPhoneField = { scan: scan };

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', scan);
	} else {
		scan();
	}

	// Forms inside Elementor popups render when the popup opens.
	if (window.jQuery) {
		window.jQuery(document).on('elementor/popup/show', scan);
	}
})();