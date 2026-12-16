import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { loadSession, OAuthError, oauth, parseSession, positiveSeconds, storeSession, subscribeSession, wait } from './deviceAuth';

export function DeviceLogin() {
  const session = useSyncExternalStore(subscribeSession, loadSession);
  const [code, setCode] = useState('');
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);

  async function login() {
    if (active.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    active.current = controller;
    setBusy(true);
    setStatus('Запрашиваем код…');
    let expired = false;
    let timer = window.setTimeout(() => { expired = true; controller.abort(); }, 20_000);
    try {
      const challenge = await oauth('device', { grant_type: 'device_code' }, signal);
      if (typeof challenge.code !== 'string' || !challenge.code || typeof challenge.user_code !== 'string' || !challenge.user_code) {
        throw new Error('Invalid challenge');
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => { expired = true; controller.abort(); }, positiveSeconds(challenge.expires_in, 300) * 1000);
      setCode(challenge.user_code);
      setStatus('Ожидаем подтверждения на сайте…');
      let interval = positiveSeconds(challenge.interval, 5);
      while (!signal.aborted) {
        await wait(interval * 1000, signal);
        let reply;
        try {
          reply = await oauth('device', { grant_type: 'device_token', code: challenge.code }, signal);
        } catch (error) {
          if (error instanceof OAuthError && error.code === 'slow_down') { interval += 5; continue; }
          if (error instanceof OAuthError && error.code === 'authorization_pending') continue;
          throw error;
        }
        if (!reply.access_token) continue;
        const next = parseSession(reply);
        if (signal.aborted) break;
        try { storeSession(next); setStatus('Вход выполнен. Сессия сохранена.'); }
        catch { setStatus('Вход выполнен, но сохранить сессию на ТВ не удалось.'); }
        break;
      }
    } catch (error) {
      if (expired) setStatus('Время ожидания истекло. Запросите новый код.');
      else if (signal.aborted) setStatus('Вход отменён.');
      else if (error instanceof OAuthError) {
        const message = error.code === 'expired_token' ? 'Код истёк.'
          : error.code === 'access_denied' ? 'Подключение отклонено.'
          : `API отклонил запрос (HTTP ${error.status}).`;
        setStatus(message);
        console.info('[OAuth test]', message);
      } else {
        setStatus('Не удалось выполнить вход. Проверьте подключение и Console / Network.');
        console.info('[OAuth test] Ошибка сети или формата ответа');
      }
    } finally {
      window.clearTimeout(timer);
      active.current = null;
      setCode('');
      setBusy(false);
    }
  }

  function logout() {
    try {
      storeSession(null);
      setStatus('Вы вышли из аккаунта на этом телевизоре.');
    } catch { setStatus('Не удалось удалить локальную сессию.'); }
  }

  return (
    <section aria-labelledby="login-title">
      <h2 id="login-title">Вход в KinoPub</h2>
      {session ? <button type="button" onClick={logout}>Выйти на этом ТВ</button>
        : <button type="button" autoFocus onClick={() => busy ? active.current?.abort() : void login()}>
          {busy ? 'Отменить вход' : 'Получить код входа'}
        </button>}
      {code && <p>Откройте <strong>kino.watch/device</strong> на телефоне или компьютере и введите код: <strong>{code}</strong></p>}
      <p role="status">{(!session && status.startsWith('Вход выполнен') ? '' : status) || (session ? 'Сессия восстановлена с этого ТВ.' : 'Нужен вход в KinoPub.')}</p>
    </section>
  );
}