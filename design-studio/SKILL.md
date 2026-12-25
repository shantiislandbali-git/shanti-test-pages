---
name: shanti-design-studio
description: Сборка рекламных креативов (статика и анимация) и блоков веба Shanti Island из элементов и движений по брифу. v0.1
---
# Shanti Design Studio v0.1 (25.12.2026)
Принцип взят у Reel Studio (папка-проект, пресет, каталог элементов и движений, лист-проверка), код и дизайн свои. Не заменяет «Дизайн-завод»: это инструмент сборки поверх его правил.

## Читать перед работой
brandbook/brand-quick.md, tone-of-voice.md, facts.md, marketing/shanti-ai-promo/CONTEXT.md. Токены: tokens/brand.json (зеркало брендбука; при споре брендбук).

## Порядок
1. `projects/<имя>/brief.json`: preset, тексты, фото (папка assets/), форматы, какие форматы анимировать.
2. `node tools/ds.cjs render <имя> [--motion]` : PNG в out/, с --motion ещё MP4 (кадры по шагу часов) и кадры для листа.
3. `node tools/ds.cjs check <имя>` : безопасные зоны, мелкий шрифт, заголовок до 5 слов. Должно быть пусто. Проверяет: безопасные зоны, размер текста на телефоне (minf в tokens), кнопка ≥44px в вебе, заголовок ≤5 слов, пересечение текстов, голова и руки в кадре и не закрыты плашкой, воздух ≥3% до текста (нужны figures в brief.json: рамки «руки-голова» на фото).
4. `node tools/ds.cjs sheet <имя>` : out/contact-sheet.png. Смотреть глазами.
4б. ОБЯЗАТЕЛЬНО слепой осмотр глазами листа рядом с эталоном Figma GjeVPGjsCIK1sZnBwJB7ne узлы 14:2 и 19:146 (только смотреть). Автопроверка не заменяет глаза.
5. Приёмка по quality-gate §9; владелец решает, публикует он сам.
Запуск: нужен playwright (облако: NODE_PATH=$(npm root -g)). На Mac Studio анимацию рендерить только под замком outbox/LOCK.

## Состав
tokens/ · elements/ (css + catalog) · motions/ (JS без библиотек + catalog) · templates/ad.html (раскладки stack, split, overlay, compact) и templates/collage.html (песочный фон + 3 фото + карточка) · tools/ds.cjs · projects/ · assets/ (шрифты и знак из мастера карусели).
Форматы в токенах: feed 4:5, story, 1:1, 1200x628, 728x90, 320x100, веб первый экран и блок 1440/390. Не готово: панель accepted/needs fix, перенос в Figma, Photoshop-шаг, 3D/параллакс.
Правило: фото только реальные, лица только с согласием; слово AI видно; одна цветная плашка на макет.
