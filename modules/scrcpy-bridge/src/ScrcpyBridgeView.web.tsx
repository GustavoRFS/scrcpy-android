import { ScrcpyBridgeViewProps } from './ScrcpyBridge.types';

// ScrcpyBridgeView is not available on the web platform.
export default function ScrcpyBridgeView(_props: ScrcpyBridgeViewProps) {
  throw new Error('ScrcpyBridgeView is not available on the web platform.');
}
