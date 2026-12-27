# KinoWatch для LG webOS

Автономное приложение для LG OLED55C46LA (webOS 26). Прототип поддерживает вход по коду устройства, каталог с разделами «Фильмы» и «Сериалы», поиск по названию в выбранном разделе и прямое воспроизведение фильмов и серий KinoPub. В карточке сериала можно выбрать сезон и запустить серию из горизонтальной ленты с миниатюрами. Ввод ID доступен в настройках, в разделе «Диагностика». С v0.1.5 сессия обновляется перед запросом при скором истечении токена или после HTTP 401. Сессия хранится локально на ТВ без дополнительного шифрования. См. [план разработки](PLAN.md).

## На MacBook

Нужен Node.js 20.19+ (ветка 20) или 22.12+. Инструменты сборки, включая webOS CLI, устанавливаются локально в проект.

```sh
npm ci
npm run dev         # открыть адрес Vite; сам HLS проверять на телевизоре
npm run check       # проверка TypeScript
npm test            # тесты обновления сессии без живого аккаунта
npm run build       # HTML, JS, CSS и метаданные в dist/
npm run package:ipk # пересобрать dist/ и создать .ipk в artifacts/
```

Пакет текущей версии: `artifacts/com.davletova.kinowatch_0.2.36_all.ipk`. Версия приложения доступна в «Настройках».

## Установка на ТВ (следующий этап)

1. Подключить MacBook и ТВ к одной сети. Установить **Developer Mode** на ТВ, войти с аккаунтом LG Developer, включить **Dev Mode**, а после перезагрузки — **Key Server**.
2. В Dev Manager добавить ТВ по IP и коду (Passphrase) с экрана Developer Mode. Выбрать **Install** и указать `.ipk`.
3. Открыть KinoWatch из меню ТВ при остановленном Vite. В списке «Популярное» выбрать фильм стрелками и OK, проверить карточку и кнопку «Смотреть». В полноэкранном плеере OK при скрытой панели ставит видео на паузу и показывает управление. «Назад» при скрытой панели сначала показывает управление. При открытой панели следующее нажатие возвращает в карточку, а оттуда — в каталог с фокусом на выбранном фильме. В конце списка проверить «Показать ещё».

Вместо Dev Manager можно [подключить ТВ через webOS CLI](https://webostv.developer.lge.com/develop/getting-started/developer-mode-app#connecting-with-cli). После настройки устройства (здесь оно названо `myTV`):

```sh
npx --no-install ares-install --device myTV artifacts/com.davletova.kinowatch_0.2.36_all.ipk
npx --no-install ares-launch --device myTV com.davletova.kinowatch
```

Продлевайте сессию Developer Mode кнопкой **EXTEND** до истечения срока: при отключении режима LG удаляет установленные через него приложения.
На главном экране «Назад» вызывает системное подтверждение выхода через [`webOS.platformBack()`](https://webostv.developer.lge.com/develop/guides/back-button). Для этого в пакет включена [библиотека LG webOSTV.js 1.2.13](https://webostv.developer.lge.com/assets/library/webOSTVjs-1.2.13.zip) с [лицензией Apache 2.0](public/vendor/webostv/LICENSE-2.0.txt).
