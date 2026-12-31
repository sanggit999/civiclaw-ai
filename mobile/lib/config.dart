/// Cấu hình lúc build: --dart-define=GATEWAY_URL=... --dart-define=GATEWAY_APP_KEY=...
class AppConfig {
  /// Địa chỉ mặc định khi chạy trên máy thật qua `adb reverse`
  static const defaultGatewayUrl = 'http://127.0.0.1:3001';
  static const gatewayUrl = String.fromEnvironment('GATEWAY_URL', defaultValue: defaultGatewayUrl);
  static const appKey = String.fromEnvironment('GATEWAY_APP_KEY');

  static const connectTimeout = Duration(seconds: 10);
  /// Thời gian im lặng tối đa giữa hai sự kiện SSE
  static const idleTimeout = Duration(seconds: 90);
  static const typewriterStep = Duration(milliseconds: 16);
  static const typewriterChars = 3;
  static const maxStoredMessages = 100;
  /// Khớp mặc định GATEWAY_APP_MAX_QUERY_LENGTH của server
  static const maxQueryLength = 2000;
}
