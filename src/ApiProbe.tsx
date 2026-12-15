import { useRef, useState } from 'react';

const endpoint = 'https://api.service-kp.com/v1/user';

export function ApiProbe() {
  const running = useRef(false);
  const [status, setStatus] = useState('Проверка ещё не запущена');

  function report(message: string) {
    setStatus(message);
    console.info('[API test]', message);
  }

  async function check() {
    if (running.current) return;
    running.current = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 12_000);
    let httpStatus: number | undefined;
    report('Запрос к API без авторизации…');
    try {
      const response = await fetch(endpoint, {
        credentials: 'omit',
        cache: 'no-store',
        signal: controller.signal,
      });
      httpStatus = response.status;
      const body = await response.text();
      let format = 'пустой ответ';
      if (body.trim()) {
        try {
          JSON.parse(body);
          format = 'JSON прочитан';
        } catch {
          format = 'ответ не в формате JSON';
        }
      }
      report(`HTTP ${httpStatus} — ${format}`);
    } catch {
      if (httpStatus !== undefined) {
        report(`HTTP ${httpStatus} — не удалось прочитать тело ответа`);
      } else {
        report(controller.signal.aborted
          ? 'Тайм-аут: 12 секунд без HTTP-ответа'
          : 'HTTP-ответ недоступен. Проверьте Network и Console: возможны сеть, TLS или CORS.');
      }
    } finally {
      window.clearTimeout(timeout);
      running.current = false;
    }
  }

  return (
    <section aria-labelledby="api-title">
      <h2 id="api-title">Проверка API KinoPub</h2>
      <button type="button" autoFocus onClick={check}>Проверить API KinoPub</button>
      <p role="status">{status}</p>
      <details>
        <summary>Сведения о веб-движке</summary>
        <p>{navigator.userAgent}</p>
        <p>Подсказка HLS: {document.createElement('video').canPlayType('application/vnd.apple.mpegurl') || 'не заявлена'}</p>
      </details>
    </section>
  );
}
