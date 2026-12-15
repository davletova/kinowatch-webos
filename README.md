# KinoWatch для LG webOS

Автономное приложение для LG OLED55C46LA (webOS 26). Текущий пакет проверяет встроенный плеер webOS на публичном HLS-потоке Apple. Входа и воспроизведения KinoPub пока нет. См. [план разработки](PLAN.md).

## На MacBook

Нужен Node.js 20.19+ (ветка 20) или 22.12+. Инструменты сборки, включая webOS CLI, устанавливаются локально в проект.

```sh
npm ci
npm run dev         # открыть адрес Vite; сам HLS проверять на телевизоре
npm run check       # проверка TypeScript
npm run build       # HTML, JS, CSS и метаданные в dist/
npm run package:ipk # пересобрать dist/ и создать .ipk в artifacts/
```

Пакет текущей версии: `artifacts/com.davletova.kinowatch_0.1.1_all.ipk`. Версия на стартовом экране берётся из `public/appinfo.json`.

## Установка на ТВ (следующий этап)

1. Подключить MacBook и ТВ к одной сети. Установить **Developer Mode** на ТВ, войти с аккаунтом LG Developer, включить **Dev Mode**, а после перезагрузки — **Key Server**.
2. В Dev Manager добавить ТВ по IP и коду (Passphrase) с экрана Developer Mode. Выбрать **Install** и указать `.ipk`.
3. Открыть KinoWatch из меню ТВ при остановленном Vite. Нажать OK на «Запустить / продолжить», проверить картинку и звук. Стрелками выбрать «Пауза» и «Вперёд на 10 с». События видны на экране и в консоли Web Inspector с меткой `[HLS test]`.

Вместо Dev Manager можно [подключить ТВ через webOS CLI](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app#connecting-with-cli). После настройки устройства (здесь оно названо `myTV`):

```sh
npx --no-install ares-install --device myTV artifacts/com.davletova.kinowatch_0.1.1_all.ipk
npx --no-install ares-launch --device myTV com.davletova.kinowatch
```

Продлевайте сессию Developer Mode кнопкой **EXTEND** до истечения срока: при отключении режима LG удаляет установленные через него приложения.
# kinowatch-webos
