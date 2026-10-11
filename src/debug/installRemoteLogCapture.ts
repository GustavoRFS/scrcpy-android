import { AppState } from 'react-native';

import { RemoteLogClient, serializeLogArguments, type RemoteLogLevel } from './remoteLogClient';
import { ScrcpyBridge } from '@/native/ScrcpyBridge';

type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug';
type ErrorUtilsLike = {
  getGlobalHandler?: () => ((error: Error, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
};
type HermesInternalLike = {
  enablePromiseRejectionTracker?: (options: {
    allRejections: boolean;
    onUnhandled: (id: number, rejection: unknown) => void;
    onHandled: (id: number, rejection: unknown) => void;
  }) => void;
};

const METHODS: ConsoleMethod[] = ['log', 'info', 'warn', 'error', 'debug'];
const LEVEL_BY_METHOD: Record<ConsoleMethod, RemoteLogLevel> = {
  log: 'info',
  info: 'info',
  warn: 'warn',
  error: 'error',
  debug: 'debug',
};

let installed = false;

export function installRemoteLogCapture(version: string): void {
  RemoteLogClient.configure(version);
  if (installed) return;
  installed = true;

  for (const method of METHODS) {
    const original = console[method].bind(console);
    console[method] = ((...args: unknown[]) => {
      Reflect.apply(original, console, args);
      RemoteLogClient.log(LEVEL_BY_METHOD[method], 'console', serializeLogArguments(args));
    }) as Console[typeof method];
  }

  const errorUtils = (globalThis as typeof globalThis & { ErrorUtils?: ErrorUtilsLike }).ErrorUtils;
  const previousHandler = errorUtils?.getGlobalHandler?.();
  if (previousHandler && errorUtils?.setGlobalHandler) {
    errorUtils.setGlobalHandler((error, isFatal) => {
      RemoteLogClient.log(isFatal ? 'error' : 'warn', 'js.exception', error.message || 'Uncaught JavaScript exception', {
        fatal: Boolean(isFatal),
        stack: error.stack ?? '',
      });
      previousHandler(error, isFatal);
    });
  }

  // React Native enables Hermes' rejection tracker only in development builds.
  // Keep its existing dev behavior intact and install a remote-only tracker for
  // Preview/Release, where uncaught promise rejections otherwise go unnoticed.
  if (!__DEV__) {
    const hermesInternal = (globalThis as typeof globalThis & { HermesInternal?: HermesInternalLike }).HermesInternal;
    hermesInternal?.enablePromiseRejectionTracker?.({
      allRejections: true,
      onUnhandled: (id, rejection) => {
        RemoteLogClient.log('error', 'js.promise', 'Unhandled promise rejection', {
          rejectionId: id,
          reason: serializeLogArguments([rejection]),
        });
      },
      onHandled: (id) => {
        RemoteLogClient.log('debug', 'js.promise', 'Promise rejection handled after being reported', { rejectionId: id });
      },
    });
  }

  AppState.addEventListener('change', (state) => {
    RemoteLogClient.log('info', 'app.lifecycle', `Application entered ${state}`, { state });
    if (state === 'background') void RemoteLogClient.flush();
  });
  RemoteLogClient.log('info', 'app.lifecycle', `Application started in ${AppState.currentState ?? 'unknown'} state`);

  ScrcpyBridge.addListener('onDiagnosticLog', (event) => {
    RemoteLogClient.log(event.level, 'native', event.message, event.fields, event.sessionId);
  });
}
