import { requireNativeView } from 'expo';
import * as React from 'react';

import { ScrcpyBridgeViewProps } from './ScrcpyBridge.types';

const NativeView: React.ComponentType<ScrcpyBridgeViewProps> = requireNativeView('ScrcpyBridge');

export default function ScrcpyBridgeView(props: ScrcpyBridgeViewProps) {
  return <NativeView {...props} />;
}
