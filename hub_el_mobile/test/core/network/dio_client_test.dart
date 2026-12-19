import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:hub_el_mobile/core/constants/app_environment.dart';
import 'package:hub_el_mobile/core/network/api_result.dart';
import 'package:hub_el_mobile/core/network/dio_client.dart';
import 'package:hub_el_mobile/core/network/interceptors/auth_interceptor.dart';
import 'package:hub_el_mobile/core/storage/token_storage_service.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('DioClient & Network Configuration Tests', () {
    late TokenStorageService tokenStorage;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      tokenStorage = TokenStorageService();
      AppConfig.setEnvironment(AppEnvironment.development);
    });

    test('1. DioClient khởi tạo thành công với cấu hình Base URL', () {
      final client = DioClient(
        tokenStorage: tokenStorage,
        baseUrl: 'http://localhost:3000',
      );

      expect(client.dio.options.baseUrl, equals('http://localhost:3000'));
      expect(client.dio.options.connectTimeout, equals(AppConfig.connectTimeout));
      expect(client.dio.options.receiveTimeout, equals(AppConfig.receiveTimeout));
      expect(client.dio.options.headers['Content-Type'], equals('application/json'));
      expect(client.dio.options.headers['Accept'], equals('application/json'));
    });

    test('2. Thay đổi Base URL động thành công', () {
      final client = DioClient(tokenStorage: tokenStorage);
      client.setBaseUrl('https://api.hub-el.com');
      expect(client.dio.options.baseUrl, equals('https://api.hub-el.com'));
    });

    test('3. ApiResult: ApiSuccess & ApiFailure đóng gói chính xác', () {
      const success = ApiSuccess<String>('Dữ liệu trả về', message: 'Thành công');
      expect(success.isSuccess, isTrue);
      expect(success.isFailure, isFalse);
      expect(success.dataOrNull, equals('Dữ liệu trả về'));

      final mapped = success.map((d) => d.length);
      expect(mapped.dataOrNull, equals(14));

      final foldResult = success.fold(
        onSuccess: (data, msg) => 'OK: $data',
        onFailure: (failure) => 'FAIL',
      );
      expect(foldResult, equals('OK: Dữ liệu trả về'));

      const failure = ApiFailure<String>(
        message: 'Lỗi máy chủ',
        statusCode: 500,
        code: 'SERVER_ERROR',
      );
      expect(failure.isSuccess, isFalse);
      expect(failure.isFailure, isTrue);
      expect(failure.dataOrNull, isNull);
    });

    test('4. AuthInterceptor tự động gắn Bearer Token khi có token trong SecureStorage', () async {
      await tokenStorage.saveTokens(accessToken: 'my_super_secret_token');

      final interceptor = AuthInterceptor(tokenStorage: tokenStorage);
      final options = RequestOptions(path: '/api/v1/dashboard/stats');

      final handler = RequestInterceptorHandler();
      await interceptor.onRequest(options, handler);

      expect(options.headers['Authorization'], equals('Bearer my_super_secret_token'));
    });

    test('5. AuthInterceptor bỏ qua gắn token khi request có requiresAuth = false', () async {
      await tokenStorage.saveTokens(accessToken: 'my_super_secret_token');

      final interceptor = AuthInterceptor(tokenStorage: tokenStorage);
      final options = RequestOptions(
        path: '/api/v1/auth/login',
        extra: {'requiresAuth': false},
      );

      final handler = RequestInterceptorHandler();
      await interceptor.onRequest(options, handler);

      expect(options.headers.containsKey('Authorization'), isFalse);
    });
  });

  group('AppConfig Environment & Android USB ADB Reverse Tests', () {
    setUp(() {
      AppConfig.setEnvironment(
        AppEnvironment.development,
        customBaseUrl: null,
        androidDevTarget: AndroidDevTarget.emulator,
      );
    });

    tearDown(() {
      AppConfig.setEnvironment(
        AppEnvironment.development,
        customBaseUrl: null,
        androidDevTarget: AndroidDevTarget.emulator,
      );
    });

    test('6. Android Emulator giữ nguyên mặc định http://10.0.2.2:3000', () {
      final url = AppConfig.resolveBaseUrl(
        environment: AppEnvironment.development,
        isWeb: false,
        platform: TargetPlatform.android,
        androidDevTarget: AndroidDevTarget.emulator,
      );
      expect(url, equals('http://10.0.2.2:3000'));
    });

    test('7. Android vật lý qua USB ADB Reverse dùng http://127.0.0.1:3000', () {
      expect(
        AppConfig.resolveAndroidDevTarget(useAdbReverse: true),
        equals(AndroidDevTarget.physicalUsb),
      );
      expect(
        AppConfig.resolveAndroidDevTarget(targetOverride: 'usb'),
        equals(AndroidDevTarget.physicalUsb),
      );
      expect(
        AppConfig.resolveAndroidDevTarget(targetOverride: 'physical'),
        equals(AndroidDevTarget.physicalUsb),
      );
      expect(
        AppConfig.resolveAndroidDevTarget(targetOverride: 'adb_reverse'),
        equals(AndroidDevTarget.physicalUsb),
      );
      expect(
        AppConfig.resolveAndroidDevTarget(targetOverride: ''),
        equals(AndroidDevTarget.emulator),
      );

      final url = AppConfig.resolveBaseUrl(
        environment: AppEnvironment.development,
        isWeb: false,
        platform: TargetPlatform.android,
        androidDevTarget: AndroidDevTarget.physicalUsb,
      );
      expect(url, equals('http://127.0.0.1:3000'));
    });

    test('8. API_BASE_URL và customBaseUrl ưu tiên cao nhất và bỏ dấu / cuối', () {
      final overrideUrl = AppConfig.resolveBaseUrl(
        environment: AppEnvironment.development,
        isWeb: false,
        platform: TargetPlatform.android,
        androidDevTarget: AndroidDevTarget.emulator,
        apiBaseUrlOverride: 'http://127.0.0.1:3000/',
      );
      expect(overrideUrl, equals('http://127.0.0.1:3000'));

      final customUrl = AppConfig.resolveBaseUrl(
        environment: AppEnvironment.production,
        isWeb: false,
        platform: TargetPlatform.android,
        customBaseUrl: 'http://192.168.1.50:3000///',
        apiBaseUrlOverride: 'http://127.0.0.1:3000',
      );
      expect(customUrl, equals('http://192.168.1.50:3000'));
    });

    test('9. Non-Android dev và Staging/Production phân giải đúng URL', () {
      expect(
        AppConfig.resolveBaseUrl(
          environment: AppEnvironment.development,
          isWeb: false,
          platform: TargetPlatform.iOS,
        ),
        equals('http://localhost:3000'),
      );
      expect(
        AppConfig.resolveBaseUrl(
          environment: AppEnvironment.development,
          isWeb: true,
          platform: TargetPlatform.android,
        ),
        equals('http://localhost:3000'),
      );
      expect(
        AppConfig.resolveBaseUrl(
          environment: AppEnvironment.staging,
          isWeb: false,
          platform: TargetPlatform.android,
        ),
        equals('https://staging-api.hub-el.com'),
      );
      expect(
        AppConfig.resolveBaseUrl(
          environment: AppEnvironment.production,
          isWeb: false,
          platform: TargetPlatform.android,
        ),
        equals('https://api.hub-el.com'),
      );
    });

    test('10. setEnvironment cập nhật androidDevTarget và đồng bộ webSocketUrl', () {
      AppConfig.setEnvironment(
        AppEnvironment.development,
        androidDevTarget: AndroidDevTarget.physicalUsb,
      );
      expect(AppConfig.androidDevTarget, equals(AndroidDevTarget.physicalUsb));
      if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
        expect(AppConfig.baseUrl, equals('http://127.0.0.1:3000'));
      }
      expect(AppConfig.webSocketUrl, equals(AppConfig.baseUrl));
    });
  });
}
