# Homework auto-check (prototype)

ИИ проверяет домашние задания онлайн-курса по рубрике и пишет черновик ответа голосом учителя.
**Студенту ничего не уходит без одобрения человека.** В LMS только чтение, пока черновик не одобрен.

*AI drafts homework feedback against a rubric in the teacher's voice; a human approves every reply before it is published.*

## Как работает

```
LMS (очередь домашек, REST)  ──►  рубрика темы + материалы урока + стиль учителя
                                   │
                                   ▼
                        Claude (structured output): вердикт по каждому пункту,
                        уверенность, кратко для владельца, черновик ответа
                                   │
                                   ▼
                  аудитор (второй, независимый вызов Claude + правила):
                  pass / fix / escalate_owner (здоровье → владельцу с объяснением)
                                   │
                                   ▼
                 карточка на одобрение ──► владелец: Отправить / Исправить / Поменять вердикт / Учителю
                                   │ (только approved/edited)
                                   ▼
                     publish --confirm ──► ответ в LMS от «Shanti Island Teacher Support»
```

1. `daily` читает очередь `GET /homework/queue`, для строк «на проверке» открывает
   `GET /homework/lessons/{lesson_id}/review?student_id=N` и берёт каждое задание в статусе `under_review`
   вместе с перепиской.
2. Для темы берётся рубрика из `rubrics/*.yaml` (10 заданий модулей 1–3).
3. Claude (`claude-opus-5-5`, structured output) возвращает: выполнен ли каждый пункт, вердикт
   (`approve`, `approve_with_notes`, `revision`, `needs_teacher`), уверенность, 2–3 строки по-русски
   для владельца и ответ студенту по-английски в стиле учителя.
4. Черновик сохраняется в `drafts/<дата>/<id>.json` со статусом `pending`, владельцу показывается карточка.
5. Аудитор (`autocheck/auditor.py`) проверяет черновик отдельно от проверяющего: вердикт против рубрики,
   факты, тон, подпись, нет упоминаний ИИ, нет медицинских советов и личных данных.
6. Тема здоровья (своя травма, боль, беременность, психическое состояние, лекарства, кризис) → вердикт
   `needs_owner`: владелец получает объяснение и варианты ответа. Проверка словами (`sensitive.py`) стоит
   поверх модели, так что ошибка модели не пропустит такой случай.
7. Публикация (`publish --confirm`): только `approved`/`edited` и только если аудит `pass`.
   Тело запроса `{decision, note}`. Когда все задания модуля приняты, LMS сама закрывает урок и открывает
   следующий модуль; бот прогресс не трогает.

## Правила безопасности (в коде, с тестами)
- Публикация без одобрения невозможна: `LmsClient.publish_review(..., approved_by_owner=False)` бросает ошибку,
  CLI отказывает для `pending`/`rejected` и без `--confirm`.
- `needs_teacher` и `needs_owner` никогда не публикуются: файлы и ссылки, жалобы, непонятные работы,
  отказ модели; здоровье — только владельцу.
- Без аудита `pass` публикации нет; после правки текста владельцем правила аудита запускаются заново.
- Подпись только «Shanti Island Teacher Support»; личные имена из `FORBIDDEN_SIGNATURE_NAMES`
  вычищаются из подписи.
- Ответ не упоминает ИИ, рубрики и баллы.
- В репозитории нет данных студентов, текстов курса и реальных ответов учителей: стиль (`STYLE_FILE`)
  и материалы (`COURSE_TEXTS_DIR`) подключаются из закрытой папки. Примеры в `examples/` вымышленные.

## Запуск

```bash
pip install -r requirements.txt
cp .env.example .env    # заполнить; ключ Claude: `ant auth login` или ANTHROPIC_API_KEY

# демо без ключа (простые проверки по ключевым словам)
python -m autocheck.cli grade examples/submissions/setup-cues-revision.json --offline

# с Claude
python -m autocheck.cli grade examples/submissions/reflection-approve.json

# ежедневный цикл с LMS (нужен пользователь-проверяющий с паролем приложения WordPress)
python -m autocheck.cli daily
python -m autocheck.cli approve 1042                    # или --reply-file edited.txt --verdict revision
python -m autocheck.cli publish 1042 --confirm

pytest -q
```

## Что проверить перед пилотом
- Точные поля строки очереди и тело `POST .../review` модуля homework (сопоставление в `cli.submission_from_row`).
- Пользователь LMS «Shanti Island Teacher Support» с правами только на проверку домашек.
- Прогон на прошлых сдачах: сравнить вердикты агента с решениями учителя.
- Стоимость: ≈1–3 цента за домашку на `claude-opus-5-5` (зависит от объёма материалов урока).

## Структура
```
autocheck/   cli.py (команды) · grader.py (Claude + офлайн) · lms.py (REST) · drafts.py · card.py · rubrics.py · models.py
rubrics/     10 рубрик (модули 1–3)
style/       шаблон стиля учителя (настоящий — вне репозитория)
examples/    вымышленные сдачи для демо
tests/       pytest
```
