import { AppState } from 'react-native';

import { RemoteLogClient, serializeLogArguments, type RemoteLogLevel } from './remoteLogClient';
import { ScrcpyBridge } from '@/native/ScrcpyBridge';

type ConsoleMethod = 'log' | 'info' | 'warn' | 'error' | 'debug';
type ErrorUtilsLike = {
  getGlobalHandler?: () => ((error: Error, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: Error, isFatal?: boolean) => void) => void;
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

  AppState.addEventListener('change', (state) => {
    RemoteLogClient.log('info', 'app.lifecycle', `Application entered ${state}`, { state });
    if (state === 'background') void RemoteLogClient.flush();
  });
  RemoteLogClient.log('info', 'app.lifecycle', `Application started in ${AppState.currentState ?? 'unknown'} state`);

  ScrcpyBridge.addListener('onDiagnosticLog', (event) => {
    RemoteLogClient.log(event.level, 'native', event.message, event.fields, event.sessionId);
  });
}
