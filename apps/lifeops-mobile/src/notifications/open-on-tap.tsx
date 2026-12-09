import { useLastNotificationResponse } from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { useEffect, useRef } from 'react';

/**
 * Al tocar una notificación, abre la pantalla que trae en data.url
 * ("/retos", "/asistente?semana=1"...). Sin esto solo se abría la app en el inicio.
 */
export function OpenOnTap() {
  const response = useLastNotificationResponse();
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!response) return;
    const id = response.notification.request.identifier + String(response.notification.date);
    if (handled.current === id) return;
    handled.current = id;
    const url = response.notification.request.content.data?.url;
    if (typeof url === 'string' && url.startsWith('/')) {
      // Espera a que el navegador esté montado (cuando la notificación abrió la app desde cero).
      setTimeout(() => router.push(url as Href), 300);
    }
  }, [response]);

  return null;
}
