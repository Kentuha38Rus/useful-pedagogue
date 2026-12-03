import React, { useEffect, useState } from 'react';
import Card from '../common/Card';
import Button from '../common/Button';
import PhosphorIcon from '../icons/PhosphorIcon';
import {
  clearInstallPrompt,
  getInstallPrompt,
  onInstallPromptChange,
} from '../../utils/installPrompt';
import styles from './InstallApp.module.scss';

const detectBrowser = () => {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  const isYandex = /YaBrowser/i.test(ua);
  const isSamsung = /SamsungBrowser/i.test(ua);
  const isOpera = /OPR|Opera/i.test(ua);
  const isEdge = /Edg/i.test(ua);
  const isFirefox = /Firefox|FxiOS/i.test(ua);
  const isChrome =
    /Chrome|CriOS/i.test(ua) &&
    !isYandex &&
    !isSamsung &&
    !isOpera &&
    !isEdge &&
    !isFirefox;
  const isSafari =
    /Safari/i.test(ua) &&
    !isChrome &&
    !isYandex &&
    !isSamsung &&
    !isOpera &&
    !isEdge &&
    !isFirefox;
  const isAndroid = /Android/i.test(ua);
  const isIOS =
    /iPhone|iPad|iPod/i.test(ua) ||
    (typeof navigator !== 'undefined' &&
      navigator.platform === 'MacIntel' &&
      navigator.maxTouchPoints > 1);
  const isInApp = /Telegram|VK|Instagram|FBAN|FBAV|OKApp|Twitter/i.test(ua);

  let name = 'Браузер';
  if (isYandex) name = 'Яндекс.Браузер';
  else if (isSafari) name = 'Safari';
  else if (isChrome) name = 'Chrome';
  else if (isEdge) name = 'Edge';
  else if (isSamsung) name = 'Samsung Internet';
  else if (isFirefox) name = 'Firefox';
  else if (isOpera) name = 'Opera';

  return {
    name,
    isYandex,
    isSafari,
    isChrome,
    isEdge,
    isSamsung,
    isFirefox,
    isOpera,
    isAndroid,
    isIOS,
    isInApp,
    isDesktop: !isAndroid && !isIOS,
  };
};

const isStandalone = () => {
  if (typeof window === 'undefined') return false;
  const media = window.matchMedia('(display-mode: standalone)');
  return media.matches || window.navigator.standalone === true;
};

const APK_URL = `${import.meta.env.BASE_URL}downloads/juurnal.apk`;

const InstallApp = () => {
  const [deferredPrompt, setDeferredPrompt] = useState(getInstallPrompt);
  const [installed, setInstalled] = useState(isStandalone);
  const [browser] = useState(detectBrowser);
  const [showHint, setShowHint] = useState(
    () =>
      !isStandalone() &&
      (browser.isYandex || browser.isIOS || browser.isInApp)
  );

  useEffect(() => {
    const unsubscribe = onInstallPromptChange((event, wasInstalled) => {
      setDeferredPrompt(event);
      if (wasInstalled) {
        setInstalled(true);
        setShowHint(false);
      }
    });

    return unsubscribe;
  }, []);

  const handleInstall = async () => {
    const promptEvent = deferredPrompt || getInstallPrompt();
    if (!promptEvent) {
      setShowHint(true);
      return;
    }

    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice && choice.outcome === 'accepted') {
        setInstalled(true);
      }
    } catch (_) {
      setShowHint(true);
    } finally {
      clearInstallPrompt();
      setDeferredPrompt(null);
    }
  };

  if (installed) return null;

  const descriptions = {
    yandexAndroid:
      'Яндекс.Браузер на Android добавляет сайт ярлыком. Для полноценного приложения с иконкой можно скачать APK.',
    yandexDesktop:
      'В Яндекс.Браузере на компьютере приложение ставится через меню браузера.',
    iosSafari:
      'На iPhone и iPad приложение добавляется на экран «Домой» через Safari. Push-уведомления на iOS работают только так.',
    iosOther:
      'На iPhone установка доступна только в Safari. Откройте сайт в Safari и добавьте на экран «Домой».',
    androidNative:
      'Установите приложение в один клик или скачайте APK, если браузер не показывает установку.',
    desktop:
      'Установите приложение в браузере — оно откроется в отдельном окне без адресной строки.',
    inApp:
      'Вы открыли сайт внутри другого приложения. Для установки откройте его в браузере.',
  };

  let description = descriptions.desktop;
  if (browser.isInApp) description = descriptions.inApp;
  else if (browser.isIOS) {
    description = browser.isSafari
      ? descriptions.iosSafari
      : descriptions.iosOther;
  } else if (browser.isYandex) {
    description = browser.isAndroid
      ? descriptions.yandexAndroid
      : descriptions.yandexDesktop;
  } else if (browser.isAndroid) {
    description = descriptions.androidNative;
  }

  const yandexSteps = browser.isAndroid
    ? [
        'Откройте меню Яндекс.Браузера — три точки в правом нижнем углу.',
        'Выберите «Добавить на главный экран» (в некоторых версиях — «Добавить ярлык»).',
        'Подтвердите добавление — иконка появится на главном экране.',
      ]
    : [
        'Откройте меню Яндекс.Браузера (три полоски в правом верхнем углу).',
        'Перейдите в «Дополнительные инструменты».',
        'Выберите «Установить приложение» или «Создать ярлык».',
      ];

  return (
    <Card className={styles.installCard}>
      <div className={styles.header}>
        <div className={styles.icon} aria-hidden="true">
          <PhosphorIcon name="deviceMobile" size={32} gradient />
        </div>
        <div className={styles.text}>
          <div className={styles.badge}>Ваш браузер: {browser.name}</div>
          <h3>Установить приложение</h3>
          <p>{description}</p>
        </div>
      </div>

      <div className={styles.actions}>
        {deferredPrompt && !browser.isIOS && (
          <Button variant="primary" onClick={handleInstall}>
            Установить приложение
          </Button>
        )}

        {browser.isAndroid && (
          <a
            href={APK_URL}
            download="juurnal.apk"
            className={styles.downloadButton}
          >
            Скачать APK для Android
          </a>
        )}

        <Button variant="secondary" onClick={() => setShowHint((value) => !value)}>
          {showHint ? 'Скрыть инструкцию' : 'Как установить'}
        </Button>
      </div>

      {browser.isAndroid && (
        <div className={styles.apkNote}>
          APK устанавливается вручную: разрешите установку из неизвестных
          источников. Это полноценное приложение с иконкой и push.
        </div>
      )}

      {showHint && (
        <div className={styles.hint}>
          {browser.isInApp && (
            <p>
              <strong>Откройте сайт в браузере.</strong> Внутри Telegram, VK,
              Instagram и других приложений установка недоступна. Скопируйте
              ссылку и откройте её в Chrome, Яндекс.Браузере или Safari.
            </p>
          )}

          {browser.isIOS && (
            <>
              <p>
                <strong>iPhone и iPad:</strong> откройте сайт <b>в Safari</b>,
                нажмите «Поделиться» (квадрат со стрелкой вверх), затем «На
                экран „Домой“» и «Добавить».
              </p>
              <p>
                Push-уведомления на iPhone работают только в Safari, начиная с
                <b> iOS 16.4</b>, и только если сайт добавлен на экран «Домой».
              </p>
            </>
          )}

          {browser.isYandex && !browser.isIOS && (
            <>
              <p>
                <strong>Яндекс.Браузер:</strong>
              </p>
              <ol className={styles.steps}>
                {yandexSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
              <p>
                После добавления разрешите уведомления — Яндекс.Браузер
                поддерживает push на Android и компьютере. Установка APK ниже
                даёт полноценную иконку приложения.
              </p>
            </>
          )}

          {browser.isAndroid && !browser.isYandex && !browser.isIOS && (
            <>
              <p>
                <strong>Android:</strong> меню браузера (три точки) →
                «Установить приложение» или «Добавить на главный экран».
              </p>
              <p>
                Если пункта нет — скачайте APK выше и установите вручную.
              </p>
            </>
          )}

          {browser.isDesktop && !browser.isYandex && (
            <>
              <p>
                <strong>Компьютер:</strong> в Chrome или Edge нажмите значок
                установки в адресной строке (или меню → «Установить
                приложение»).
              </p>
              <p>
                <strong>Safari на Mac:</strong> меню «Файл» → «Добавить на
                панель Dock».
              </p>
            </>
          )}

          <div className={styles.pushNote}>
            <PhosphorIcon name="bell" size={14} gradient /> После установки
            включите уведомления в разделе «Настройки уведомлений» — иначе push
            не придут.
          </div>
        </div>
      )}
    </Card>
  );
};

export default InstallApp;
