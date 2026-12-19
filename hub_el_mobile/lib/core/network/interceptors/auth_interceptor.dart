import 'dart:async';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import '../../constants/api_endpoints.dart';
import '../../constants/app_environment.dart';
import '../../storage/token_storage_service.dart';
import 'error_interceptor.dart';

enum _RefreshStatus {
  refreshed,
  invalidSession,
  userBanned,
  transientError,
}

class _RefreshOutcome {
  final _RefreshStatus status;
  final String? banReason;

  const _RefreshOutcome(this.status, {this.banReason});
}

/// Interceptor quản lý xác thực:
/// 1. Tự động gắn Bearer Token vào Request Header nếu có token.
/// 2. Bắt lỗi HTTP 401 (Unauthorized):
///    - Nếu token hết hạn, thực hiện Refresh Token một cách an toàn (chống concurrent duplicate refreshes).
///    - Nếu refresh thành công, tự động re-fetch request gốc.
///    - Nếu refresh thất bại do phiên không hợp lệ (401/400), xóa token và gọi callback hết hạn phiên.
///    - Nếu lỗi mạng/5xx tạm thời, giữ nguyên phiên để người dùng thử lại.
/// 3. Bắt lỗi HTTP 403 (Forbidden / USER_BANNED): Xóa token và kích hoạt callback tài khoản bị khóa.
class AuthInterceptor extends Interceptor {
  final ITokenStorageService tokenStorage;
  final VoidCallback? onSessionExpired;
  final void Function(String reason)? onUserBanned;
  final Dio? Function()? dioGetter;
  final Dio Function()? refreshDioBuilder;

  Completer<_RefreshOutcome>? _refreshCompleter;

  AuthInterceptor({
    required this.tokenStorage,
    this.onSessionExpired,
    this.onUserBanned,
    this.dioGetter,
    this.refreshDioBuilder,
  });

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final requiresAuth = options.extra['requiresAuth'] ?? true;

    if (requiresAuth) {
      final token = await tokenStorage.getAccessToken();
      if (token != null && token.isNotEmpty) {
        options.headers['Authorization'] = 'Bearer $token';
      }
    }

    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final statusCode = err.response?.statusCode;
    final responseData = err.response?.data;
    final path = err.requestOptions.path;

    // 1. Xử lý 403 Forbidden (USER_BANNED)
    if (statusCode == 403) {
      bool isBanned = false;
      String banReason = 'Tài khoản của bạn đã bị khóa!';

      if (responseData is Map) {
        final extracted = ErrorInterceptor.extractApiError(responseData);
        final code = extracted.code;
        final errorMsg = extracted.message;
        if (code == 'USER_BANNED' || ErrorInterceptor.isExplicitBanMessage(errorMsg)) {
          isBanned = true;
          if (errorMsg != null && errorMsg.isNotEmpty) {
            banReason = errorMsg;
          }
        }
      }

      if (isBanned) {
        debugPrint('⛔ [AUTH] Phát hiện tài khoản bị khóa (USER_BANNED).');
        await tokenStorage.clearTokens();
        onUserBanned?.call(banReason);
        handler.next(err);
        return;
      }
    }

    // 2. Xử lý 401 Unauthorized
    if (statusCode == 401) {
      final isSessionKicked =
          responseData is Map &&
          (responseData['code']?.toString() == 'SESSION_KICKED' ||
              (responseData['error'] is Map &&
                  responseData['error']['code']?.toString() == 'SESSION_KICKED'));
      final isAuthEndpoint = path.contains(ApiEndpoints.login) ||
          path.contains(ApiEndpoints.register) ||
          path.contains(ApiEndpoints.refreshToken);
      final isRetry = err.requestOptions.extra['isRetry'] == true;

      if (!isSessionKicked && !isAuthEndpoint && !isRetry) {
        final refreshToken = await tokenStorage.getRefreshToken();
        if (refreshToken != null && refreshToken.isNotEmpty) {
          final outcome = await _tryRefreshToken(refreshToken);
          switch (outcome.status) {
            case _RefreshStatus.refreshed:
              final newAccessToken = await tokenStorage.getAccessToken();
              if (newAccessToken != null && dioGetter != null) {
                final dio = dioGetter!();
                if (dio != null) {
                  try {
                    final options = err.requestOptions;
                    options.headers['Authorization'] = 'Bearer $newAccessToken';
                    options.extra['isRetry'] = true;
                    final response = await dio.fetch(options);
                    return handler.resolve(response);
                  } on DioException catch (retryErr) {
                    return handler.next(retryErr);
                  } catch (_) {
                    return handler.next(err);
                  }
                }
              }
              return handler.next(err);
            case _RefreshStatus.userBanned:
              debugPrint('⛔ [AUTH] Tài khoản bị khóa khi làm mới phiên.');
              await tokenStorage.clearTokens();
              onUserBanned?.call(outcome.banReason ?? 'Tài khoản của bạn đã bị khóa!');
              handler.next(err);
              return;
            case _RefreshStatus.transientError:
              debugPrint('⚠️ [AUTH] Lỗi mạng/máy chủ tạm thời khi refresh token, giữ nguyên phiên.');
              handler.next(err);
              return;
            case _RefreshStatus.invalidSession:
              break;
          }
        }
      }

      if (!isAuthEndpoint) {
        debugPrint('⚠️ [AUTH] Phát hiện HTTP 401: Phiên đăng nhập đã hết hạn.');
        await tokenStorage.clearTokens();
        onSessionExpired?.call();
      }
    }

    handler.next(err);
  }

  Future<_RefreshOutcome> _tryRefreshToken(String refreshToken) async {
    if (_refreshCompleter != null) {
      return await _refreshCompleter!.future;
    }

    final completer = Completer<_RefreshOutcome>();
    _refreshCompleter = completer;

    try {
      final refreshDio = refreshDioBuilder?.call() ??
          Dio(
            BaseOptions(
              baseUrl: AppConfig.baseUrl,
              connectTimeout: const Duration(seconds: 10),
              receiveTimeout: const Duration(seconds: 10),
              headers: {'Content-Type': 'application/json'},
            ),
          );

      final response = await refreshDio.post(
        ApiEndpoints.refreshToken,
        data: {'refreshToken': refreshToken},
      );

      if (response.statusCode == 200 && response.data is Map) {
        final data = response.data['data'] ?? response.data;
        final newAccessToken = data['accessToken']?.toString();
        final newRefreshToken = data['refreshToken']?.toString();

        if (newAccessToken != null) {
          await tokenStorage.saveTokens(
            accessToken: newAccessToken,
            refreshToken: newRefreshToken ?? refreshToken,
          );
          const outcome = _RefreshOutcome(_RefreshStatus.refreshed);
          completer.complete(outcome);
          return outcome;
        }
      }

      const outcome = _RefreshOutcome(_RefreshStatus.invalidSession);
      completer.complete(outcome);
      return outcome;
    } on DioException catch (e) {
      final status = e.response?.statusCode;
      late final _RefreshOutcome outcome;
      if (status == 403) {
        final extracted = ErrorInterceptor.extractApiError(e.response?.data);
        if (extracted.code == 'USER_BANNED' ||
            ErrorInterceptor.isExplicitBanMessage(extracted.message)) {
          outcome = _RefreshOutcome(
            _RefreshStatus.userBanned,
            banReason: extracted.message,
          );
        } else {
          outcome = const _RefreshOutcome(_RefreshStatus.invalidSession);
        }
      } else if (status == 400 || status == 401 || status == 404) {
        outcome = const _RefreshOutcome(_RefreshStatus.invalidSession);
      } else {
        outcome = const _RefreshOutcome(_RefreshStatus.transientError);
      }
      completer.complete(outcome);
      return outcome;
    } catch (_) {
      const outcome = _RefreshOutcome(_RefreshStatus.transientError);
      completer.complete(outcome);
      return outcome;
    } finally {
      _refreshCompleter = null;
    }
  }
}
