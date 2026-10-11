// Re-export the native module. On web, it will be resolved to ScrcpyBridgeModule.web.ts
// and on native platforms to ScrcpyBridgeModule.ts
export { default } from './src/ScrcpyBridgeModule';
export { default as ScrcpyBridgeView } from './src/ScrcpyBridgeView';
export * from './src/ScrcpyBridge.types';
