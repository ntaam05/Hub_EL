import 'dart:io';
import 'package:flutter/foundation.dart';
import '../constants/app_environment.dart';

/// Theo dõi trạng thái kết nối mạng tới máy chủ Hub-EL
class ConnectivityService {
  ConnectivityService._();

  static final ConnectivityService instance = ConnectivityService._();

  /// `true` khi thiết bị đang ngoại tuyến / không kết nối được máy chủ
  final ValueNotifier<bool> isOffline = ValueNotifier<bool>(false);

  void setOffline(bool value) {
    if (isOffline.value != value) {
      isOffline.value = value;
    }
  }

  /// Kiểm tra kết nối TCP tới máy chủ backend (nhanh, hoạt động cả với localhost/10.0.2.2)
  Future<bool> checkNow() async {
    try {
      final uri = Uri.parse(AppConfig.baseUrl);
      final port = uri.hasPort
          ? uri.port
          : (uri.scheme == 'https' ? 443 : 80);
      final socket = await Socket.connect(
        uri.host,
        port,
        timeout: const Duration(seconds: 2),
      );
      await socket.close();
      setOffline(false);
      return true;
    } catch (_) {
      setOffline(true);
      return false;
    }
  }
}
