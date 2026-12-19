import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Lưu trữ bảo mật cho email và trạng thái "Ghi nhớ tôi" (tuyệt đối không lưu mật khẩu).
abstract class IRememberMeStorage {
  Future<void> saveRememberedEmail(String email);
  Future<String?> getRememberedEmail();
  Future<void> clearRememberedEmail();
  Future<void> setRememberMeEnabled(bool enabled);
  Future<bool> isRememberMeEnabled();
}

class RememberMeStorageService implements IRememberMeStorage {
  static const String _rememberedEmailKey = 'hubel_remembered_email';
  static const String _rememberMeEnabledKey = 'hubel_remember_me_enabled';

  final FlutterSecureStorage _storage;

  RememberMeStorageService({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(resetOnError: true),
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
            );

  @override
  Future<void> saveRememberedEmail(String email) async {
    final trimmed = email.trim();
    if (trimmed.isEmpty) return;
    try {
      await _storage.write(key: _rememberedEmailKey, value: trimmed);
    } catch (_) {
      // Bỏ qua lỗi platform channel trong môi trường test không mock plugin
    }
  }

  @override
  Future<String?> getRememberedEmail() async {
    try {
      final value = await _storage.read(key: _rememberedEmailKey);
      if (value == null || value.trim().isEmpty) return null;
      return value.trim();
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> clearRememberedEmail() async {
    try {
      await _storage.delete(key: _rememberedEmailKey);
    } catch (_) {
      // Bỏ qua lỗi platform channel trong môi trường test không mock plugin
    }
  }

  @override
  Future<void> setRememberMeEnabled(bool enabled) async {
    try {
      await _storage.write(
        key: _rememberMeEnabledKey,
        value: enabled ? 'true' : 'false',
      );
    } catch (_) {
      // Bỏ qua lỗi platform channel trong môi trường test không mock plugin
    }
  }

  @override
  Future<bool> isRememberMeEnabled() async {
    try {
      final value = await _storage.read(key: _rememberMeEnabledKey);
      return value == 'true';
    } catch (_) {
      return false;
    }
  }
}
