import 'package:flutter/foundation.dart';

enum AppEnvironment {
  development,
  staging,
  production,
}

enum AndroidDevTarget {
  emulator,
  physicalUsb,
}

/// Cấu hình môi trường mạng và các tham số kỹ thuật của Hub-EL
class AppConfig {
  static const String androidEmulatorBaseUrl = 'http://10.0.2.2:3000';
  static const String androidUsbDeviceBaseUrl = 'http://127.0.0.1:3000';
  static const String localHostBaseUrl = 'http://localhost:3000';

  static const String _envOverride = String.fromEnvironment('APP_ENV');
  static const String _apiBaseUrlOverride =
      String.fromEnvironment('API_BASE_URL');
  static const bool _useAdbReverseOverride = bool.fromEnvironment(
    'USE_ADB_REVERSE',
    defaultValue: false,
  );
  static const String _androidDevTargetOverride = String.fromEnvironment(
    'ANDROID_DEV_TARGET',
  );
  static const String _googleServerClientIdOverride = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
    defaultValue:
        '347743652273-vr0b9e1k7ahl8201h0eaoeh6h8vcisu5.apps.googleusercontent.com',
  );

  static AndroidDevTarget resolveAndroidDevTarget({
    bool useAdbReverse = false,
    String targetOverride = '',
  }) {
    if (useAdbReverse) {
      return AndroidDevTarget.physicalUsb;
    }
    switch (targetOverride.trim().toLowerCase()) {
      case 'usb':
      case 'physical':
      case 'physical_usb':
      case 'device':
      case 'adb':
      case 'adb_reverse':
        return AndroidDevTarget.physicalUsb;
      default:
        return AndroidDevTarget.emulator;
    }
  }

  static AppEnvironment _resolveInitialEnvironment() {
    switch (_envOverride.trim().toLowerCase()) {
      case 'development':
      case 'dev':
        return AppEnvironment.development;
      case 'staging':
        return AppEnvironment.staging;
      case 'production':
      case 'prod':
        return AppEnvironment.production;
      default:
        return kDebugMode
            ? AppEnvironment.development
            : AppEnvironment.production;
    }
  }

  static AppEnvironment _environment = _resolveInitialEnvironment();
  static AndroidDevTarget _androidDevTarget = resolveAndroidDevTarget(
    useAdbReverse: _useAdbReverseOverride,
    targetOverride: _androidDevTargetOverride,
  );

  static String? _customBaseUrl;

  /// Thiết lập môi trường chạy ứng dụng
  static void setEnvironment(
    AppEnvironment env, {
    String? customBaseUrl,
    AndroidDevTarget? androidDevTarget,
  }) {
    _environment = env;
    _customBaseUrl = customBaseUrl;
    if (androidDevTarget != null) {
      _androidDevTarget = androidDevTarget;
    }
  }

  static AppEnvironment get environment => _environment;
  static AndroidDevTarget get androidDevTarget => _androidDevTarget;

  static String resolveBaseUrl({
    required AppEnvironment environment,
    required bool isWeb,
    required TargetPlatform platform,
    AndroidDevTarget androidDevTarget = AndroidDevTarget.emulator,
    String? customBaseUrl,
    String apiBaseUrlOverride = '',
  }) {
    if (customBaseUrl != null && customBaseUrl.trim().isNotEmpty) {
      return customBaseUrl.trim().replaceAll(RegExp(r'/+$'), '');
    }

    final definedUrl = apiBaseUrlOverride.trim();
    if (definedUrl.isNotEmpty) {
      return definedUrl.replaceAll(RegExp(r'/+$'), '');
    }

    switch (environment) {
      case AppEnvironment.development:
        // Android Emulator mặc định dùng 10.0.2.2; điện thoại Android thật qua USB ADB Reverse dùng 127.0.0.1
        if (!isWeb && platform == TargetPlatform.android) {
          return androidDevTarget == AndroidDevTarget.physicalUsb
              ? androidUsbDeviceBaseUrl
              : androidEmulatorBaseUrl;
        }
        return localHostBaseUrl;

      case AppEnvironment.staging:
        return 'https://staging-api.hub-el.com';

      case AppEnvironment.production:
        return 'https://api.hub-el.com';
    }
  }

  /// Địa chỉ Base URL máy chủ backend
  /// Mặc định:
  /// - Development (Android Emulator): http://10.0.2.2:3000
  /// - Development (Android thật qua USB ADB Reverse): `--dart-define=USE_ADB_REVERSE=true`
  ///   hoặc `--dart-define=ANDROID_DEV_TARGET=usb` -> http://127.0.0.1:3000
  /// - Development (iOS / Desktop / Web): http://localhost:3000
  /// - Override trực tiếp bất kỳ môi trường nào: `--dart-define=API_BASE_URL=...`
  static String get baseUrl => resolveBaseUrl(
        environment: _environment,
        isWeb: kIsWeb,
        platform: defaultTargetPlatform,
        androidDevTarget: _androidDevTarget,
        customBaseUrl: _customBaseUrl,
        apiBaseUrlOverride: _apiBaseUrlOverride,
      );

  /// Địa chỉ máy chủ Socket.io Realtime (dùng chung cổng với HTTP server)
  static String get webSocketUrl => baseUrl;

  /// Google OAuth 2.0 Web Client ID (dùng làm serverClientId trên Mobile để lấy idToken và xác thực)
  static const String googleServerClientId = _googleServerClientIdOverride;

  // Thời gian chờ mạng tối đa (Timeout)
  static const Duration connectTimeout = Duration(seconds: 30);
  static const Duration receiveTimeout = Duration(seconds: 60);
  static const Duration sendTimeout = Duration(seconds: 30);

  /// Cho phép in log request/response (chỉ bật ở Development / Debug)
  static bool get enableLogging =>
      _environment == AppEnvironment.development && kDebugMode;
}

