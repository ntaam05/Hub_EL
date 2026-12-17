import '../../../../core/errors/app_exceptions.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/connectivity_service.dart';
import '../../../../core/storage/offline_cache_service.dart';
import '../../../../core/storage/token_storage_service.dart';
import '../../domain/entities/user_entity.dart';
import '../../domain/repositories/auth_repository.dart';
import '../datasources/auth_remote_data_source.dart';
import '../models/user_model.dart';

class AuthRepositoryImpl implements IAuthRepository {
  final IAuthRemoteDataSource remoteDataSource;
  final ITokenStorageService tokenStorage;
  final OfflineCacheService offlineCache;

  AuthRepositoryImpl({
    required this.remoteDataSource,
    required this.tokenStorage,
    OfflineCacheService? offlineCache,
  }) : offlineCache = offlineCache ?? OfflineCacheService();

  bool _isNetworkFailure(ApiFailure<dynamic> failure) {
    if (failure.statusCode != null) return false;
    final msg = failure.message.toLowerCase();
    return failure.exception is NetworkException ||
        failure.code == 'NO_INTERNET' ||
        failure.code == 'CONNECTION_TIMEOUT' ||
        failure.code == 'UNKNOWN_DIO_ERROR' ||
        msg.contains('kết nối') ||
        msg.contains('internet') ||
        msg.contains('socket') ||
        msg.contains('timeout');
  }

  Future<ApiSuccess<UserEntity>> _buildOfflineLoginSuccess(String email) async {
    ConnectivityService.instance.setOffline(true);
    final cachedUser = await offlineCache.getCachedUser();
    final trimmedEmail = email.trim();
    if (cachedUser != null &&
        (trimmedEmail.isEmpty ||
            cachedUser.email.trim().toLowerCase() == trimmedEmail.toLowerCase())) {
      return ApiSuccess<UserEntity>(
        cachedUser,
        message: 'Đăng nhập ngoại tuyến (Offline)',
      );
    }
    final offlineUser = cachedUser ??
        UserModel(
          id: 'offline_user',
          email: trimmedEmail.isNotEmpty ? trimmedEmail : 'offline@hub-el.local',
          name: trimmedEmail.isNotEmpty
              ? trimmedEmail.split('@').first
              : 'Học viên Offline',
        );
    return ApiSuccess<UserEntity>(
      offlineUser,
      message: 'Đăng nhập ngoại tuyến (Offline)',
    );
  }

  @override
  Future<ApiResult<UserEntity>> login({
    required String email,
    required String password,
  }) async {
    final isOnline = await ConnectivityService.instance.checkNow();
    if (!isOnline) {
      return _buildOfflineLoginSuccess(email);
    }

    final result = await remoteDataSource.login(
      email: email,
      password: password,
    );

    return result.fold(
      onSuccess: (authModel, message) async {
        ConnectivityService.instance.setOffline(false);
        await tokenStorage.saveTokens(
          accessToken: authModel.accessToken,
          refreshToken: authModel.refreshToken,
          userId: authModel.user.id,
        );
        await offlineCache.saveCachedUser(authModel.user);
        return ApiSuccess<UserEntity>(authModel.user, message: message);
      },
      onFailure: (failure) async {
        if (_isNetworkFailure(failure)) {
          return _buildOfflineLoginSuccess(email);
        }
        return ApiFailure<UserEntity>(
          message: failure.message,
          statusCode: failure.statusCode,
          code: failure.code,
          details: failure.details,
        );
      },
    );
  }

  @override
  Future<ApiResult<UserEntity>> register({
    required String email,
    required String password,
    required String name,
    String? code,
  }) async {
    final result = await remoteDataSource.register(
      email: email,
      password: password,
      name: name,
      code: code,
    );

    return result.fold(
      onSuccess: (authModel, message) async {
        ConnectivityService.instance.setOffline(false);
        await tokenStorage.saveTokens(
          accessToken: authModel.accessToken,
          refreshToken: authModel.refreshToken,
          userId: authModel.user.id,
        );
        await offlineCache.saveCachedUser(authModel.user);
        return ApiSuccess<UserEntity>(authModel.user, message: message);
      },
      onFailure: (failure) async {
        if (_isNetworkFailure(failure)) {
          ConnectivityService.instance.setOffline(true);
          final cachedUser = await offlineCache.getCachedUser();
          final trimmedEmail = email.trim();
          if (cachedUser != null &&
              (trimmedEmail.isEmpty ||
                  cachedUser.email.trim().toLowerCase() ==
                      trimmedEmail.toLowerCase())) {
            return ApiSuccess<UserEntity>(
              cachedUser,
              message: 'Đăng nhập ngoại tuyến (Offline)',
            );
          }
          // Nếu chưa có cache khớp email, vẫn cho vào trang chủ ở chế độ Offline
          final offlineUser = cachedUser ??
              UserModel(
                id: 'offline_user',
                email: trimmedEmail.isNotEmpty ? trimmedEmail : 'offline@hub-el.local',
                name: trimmedEmail.isNotEmpty
                    ? trimmedEmail.split('@').first
                    : 'Học viên Offline',
              );
          return ApiSuccess<UserEntity>(
            offlineUser,
            message: 'Đăng nhập ngoại tuyến (Offline)',
          );
        }
        return ApiFailure<UserEntity>(
          message: failure.message,
          statusCode: failure.statusCode,
          code: failure.code,
          details: failure.details,
        );
      },
    );
  }

  @override
  Future<ApiResult<void>> sendRegisterOtp({required String email}) {
    return remoteDataSource.sendRegisterOtp(email: email);
  }

  @override
  Future<ApiResult<UserEntity>> getCurrentUser() async {
    final result = await remoteDataSource.getCurrentUser();
    return result.fold(
      onSuccess: (user, message) async {
        ConnectivityService.instance.setOffline(false);
        await offlineCache.saveCachedUser(user);
        return ApiSuccess<UserEntity>(user, message: message);
      },
      onFailure: (failure) async {
        if (_isNetworkFailure(failure)) {
          ConnectivityService.instance.setOffline(true);
          final cachedUser = await offlineCache.getCachedUser();
          if (cachedUser != null) {
            return ApiSuccess<UserEntity>(
              cachedUser,
              message: 'Đang hoạt động ở chế độ Ngoại tuyến (Offline)',
            );
          }
        }
        return ApiFailure<UserEntity>(
          message: failure.message,
          statusCode: failure.statusCode,
          code: failure.code,
          details: failure.details,
        );
      },
    );
  }

  @override
  Future<ApiResult<UserEntity>> googleSignIn({
    required String email,
    String? name,
    String? image,
    String? idToken,
  }) async {
    final result = await remoteDataSource.googleSignIn(
      email: email,
      name: name,
      image: image,
      idToken: idToken,
    );

    return result.fold(
      onSuccess: (authModel, message) async {
        ConnectivityService.instance.setOffline(false);
        await tokenStorage.saveTokens(
          accessToken: authModel.accessToken,
          refreshToken: authModel.refreshToken,
          userId: authModel.user.id,
        );
        await offlineCache.saveCachedUser(authModel.user);
        return ApiSuccess<UserEntity>(authModel.user, message: message);
      },
      onFailure: (failure) async {
        if (_isNetworkFailure(failure)) {
          ConnectivityService.instance.setOffline(true);
          final cachedUser = await offlineCache.getCachedUser();
          final trimmedEmail = email.trim();
          if (cachedUser != null &&
              (trimmedEmail.isEmpty ||
                  cachedUser.email.trim().toLowerCase() ==
                      trimmedEmail.toLowerCase())) {
            return ApiSuccess<UserEntity>(
              cachedUser,
              message: 'Đăng nhập ngoại tuyến (Offline)',
            );
          }
          // Nếu chưa có cache khớp email, vẫn cho vào trang chủ ở chế độ Offline
          final offlineUser = cachedUser ??
              UserModel(
                id: 'offline_user',
                email: trimmedEmail.isNotEmpty ? trimmedEmail : 'offline@hub-el.local',
                name: trimmedEmail.isNotEmpty
                    ? trimmedEmail.split('@').first
                    : 'Học viên Offline',
              );
          return ApiSuccess<UserEntity>(
            offlineUser,
            message: 'Đăng nhập ngoại tuyến (Offline)',
          );
        }
        return ApiFailure<UserEntity>(
          message: failure.message,
          statusCode: failure.statusCode,
          code: failure.code,
          details: failure.details,
        );
      },
    );
  }

  @override
  Future<ApiResult<void>> logout() async {
    try {
      await remoteDataSource.logout();
    } catch (_) {
      // Bỏ qua lỗi mạng khi logout để luôn xóa token cục bộ
    } finally {
      await tokenStorage.clearTokens();
      await offlineCache.clearCachedUser();
    }
    return const ApiSuccess<void>(null, message: 'Đăng xuất thành công.');
  }

  @override
  Future<ApiResult<void>> forgotPassword({required String email}) {
    return remoteDataSource.forgotPassword(email: email);
  }

  @override
  Future<ApiResult<void>> verifyResetPassword({
    required String email,
    required String code,
    required String newPassword,
  }) {
    return remoteDataSource.verifyResetPassword(
      email: email,
      code: code,
      newPassword: newPassword,
    );
  }

  @override
  Future<bool> isAuthenticated() async {
    return await tokenStorage.hasAccessToken();
  }
}
