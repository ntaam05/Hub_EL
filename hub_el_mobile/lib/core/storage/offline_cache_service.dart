import 'dart:convert';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import '../../features/authentication/data/models/user_model.dart';
import '../../features/practice/data/models/quiz_history_model.dart';

/// Lưu trữ dữ liệu cục bộ phục vụ chế độ Ngoại tuyến (Offline Mode):
/// - Hồ sơ người dùng gần nhất (để vào trang chủ khi mất mạng)
/// - Lịch sử bài tập đã làm (để ôn tập trong Góc Luyện Tập khi mất mạng)
class OfflineCacheService {
  static const String _cachedUserKey = 'hubel_offline_user';
  static const String _cachedQuizHistoryKey = 'hubel_offline_quiz_history';
  static const String _rememberedEmailKey = 'hubel_remembered_email';

  final FlutterSecureStorage _storage;

  OfflineCacheService({FlutterSecureStorage? storage})
      : _storage = storage ??
            const FlutterSecureStorage(
              aOptions: AndroidOptions(resetOnError: true),
              iOptions: IOSOptions(accessibility: KeychainAccessibility.first_unlock),
            );

  Future<void> saveCachedUser(UserModel user) async {
    try {
      await _storage.write(
        key: _cachedUserKey,
        value: jsonEncode(user.toJson()),
      );
    } catch (_) {}
  }

  Future<UserModel?> getCachedUser() async {
    try {
      final raw = await _storage.read(key: _cachedUserKey);
      if (raw == null || raw.isEmpty) return null;
      final map = jsonDecode(raw);
      if (map is Map<String, dynamic>) {
        return UserModel.fromJson(map);
      }
      if (map is Map) {
        return UserModel.fromJson(Map<String, dynamic>.from(map));
      }
    } catch (_) {}
    return null;
  }

  Future<void> saveCachedQuizHistory(List<dynamic> rawHistoryList) async {
    try {
      await _storage.write(
        key: _cachedQuizHistoryKey,
        value: jsonEncode(rawHistoryList),
      );
    } catch (_) {}
  }

  Future<List<QuizHistoryModel>> getCachedQuizHistory() async {
    try {
      final raw = await _storage.read(key: _cachedQuizHistoryKey);
      if (raw == null || raw.isEmpty) return [];
      final decoded = jsonDecode(raw);
      if (decoded is List) {
        return decoded
            .whereType<Map>()
            .map((e) => QuizHistoryModel.fromJson(Map<String, dynamic>.from(e)))
            .toList();
      }
    } catch (_) {}
    return [];
  }

  Future<void> clearCachedUser() async {
    try {
      await _storage.delete(key: _cachedUserKey);
    } catch (_) {}
  }

  Future<void> saveRememberedEmail(String email) async {
    try {
      await _storage.write(key: _rememberedEmailKey, value: email.trim());
    } catch (_) {}
  }

  Future<String?> getRememberedEmail() async {
    try {
      return await _storage.read(key: _rememberedEmailKey);
    } catch (_) {
      return null;
    }
  }

  Future<void> clearRememberedEmail() async {
    try {
      await _storage.delete(key: _rememberedEmailKey);
    } catch (_) {}
  }
}
