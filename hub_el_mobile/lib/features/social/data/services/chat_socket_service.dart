import 'package:flutter/foundation.dart';
// ignore: library_prefixes
import 'package:socket_io_client/socket_io_client.dart' as IO;
import '../../../../core/constants/app_environment.dart';
import '../../../../core/storage/token_storage_service.dart';

/// Dịch vụ kết nối Socket.IO Realtime cho Chat
class ChatSocketService {
  final ITokenStorageService? tokenStorage;
  IO.Socket? _socket;
  String? _connectedUserId;
  final Set<int> _joinedGroupIds = <int>{};
  void Function(Map<String, dynamic> data)? _onReceiveMessageHandler;
  void Function(Map<String, dynamic> data)? _onProfileUpdatedHandler;
  void Function(Map<String, dynamic> data)? _onSessionKickedHandler;
  void Function(Map<String, dynamic> data)? _onNotificationNewHandler;

  ChatSocketService({this.tokenStorage});

  bool get isConnected => _socket?.connected ?? false;

  void _attachReceiveMessageListener() {
    final socket = _socket;
    final handler = _onReceiveMessageHandler;
    if (socket == null || handler == null) return;
    socket.off('receive_message');
    socket.on('receive_message', (data) {
      debugPrint('📥 [Socket.IO] Nhận tin nhắn mới realtime: $data');
      if (data is Map<String, dynamic>) {
        handler(data);
      } else if (data is Map) {
        handler(Map<String, dynamic>.from(data));
      }
    });
  }

  void _attachProfileUpdatedListener() {
    final socket = _socket;
    final handler = _onProfileUpdatedHandler;
    if (socket == null || handler == null) return;
    socket.off('profile_updated');
    socket.on('profile_updated', (data) {
      debugPrint('📥 [Socket.IO] Nhận cập nhật hồ sơ realtime');
      if (data is Map<String, dynamic>) {
        handler(data);
      } else if (data is Map) {
        handler(Map<String, dynamic>.from(data));
      }
    });
  }

  void _attachSessionKickedListener() {
    final socket = _socket;
    final handler = _onSessionKickedHandler;
    if (socket == null || handler == null) return;
    socket.off('session_kicked');
    socket.on('session_kicked', (data) {
      debugPrint('⚠️ [Socket.IO] Nhận thông báo đăng nhập nơi khác: $data');
      if (data is Map<String, dynamic>) {
        handler(data);
      } else if (data is Map) {
        handler(Map<String, dynamic>.from(data));
      } else {
        handler({});
      }
    });
  }

  void _attachNotificationNewListener() {
    final socket = _socket;
    final handler = _onNotificationNewHandler;
    if (socket == null || handler == null) return;
    socket.off('notification:new');
    socket.on('notification:new', (data) {
      if (data is Map<String, dynamic>) {
        handler(data);
      } else if (data is Map) {
        handler(Map<String, dynamic>.from(data));
      } else {
        handler({});
      }
    });
  }

  /// Kết nối tới máy chủ Socket.IO và tham gia phòng cá nhân
  Future<void> connect(String currentUserId, {String? token}) async {
    if (_socket != null && _socket!.connected && _connectedUserId == currentUserId) {
      return;
    }
    if (_socket != null && _connectedUserId != currentUserId) {
      disconnect();
    }

    _connectedUserId = currentUserId;
    final serverUrl = AppConfig.webSocketUrl;
    final authToken = token ?? await tokenStorage?.getAccessToken();

    debugPrint('🔌 [Socket.IO] Đang kết nối tới: $serverUrl cho User: $currentUserId (HasToken: ${authToken != null})');

    final builder = IO.OptionBuilder()
        .setTransports(['websocket', 'polling'])
        .disableAutoConnect()
        .enableReconnection()
        .setReconnectionAttempts(10)
        .setReconnectionDelay(1000);

    if (authToken != null && authToken.isNotEmpty) {
      builder.setAuth({'token': authToken});
      builder.setExtraHeaders({'Authorization': 'Bearer $authToken'});
    }

    _socket = IO.io(serverUrl, builder.build());

    _socket!.onConnect((_) {
      debugPrint('🟢 [Socket.IO] Kết nối thành công! Socket ID: ${_socket!.id}');
      // Tham gia phòng nhận tin nhắn của chính mình và các nhóm đã mở
      _socket!.emit('join_room', currentUserId);
      for (final groupId in _joinedGroupIds) {
        _socket!.emit('join_room', 'group_$groupId');
      }
    });

    _socket!.onDisconnect((_) {
      debugPrint('🔴 [Socket.IO] Đã ngắt kết nối');
    });

    _socket!.onConnectError((err) {
      debugPrint('⚠️ [Socket.IO] Lỗi kết nối: $err');
    });

    _attachReceiveMessageListener();
    _attachProfileUpdatedListener();
    _attachSessionKickedListener();
    _attachNotificationNewListener();

    _socket!.connect();
  }

  /// Tham gia phòng nhóm
  void joinGroup(int groupId) {
    _joinedGroupIds.add(groupId);
    if (_socket != null && _socket!.connected) {
      _socket!.emit('join_room', 'group_$groupId');
    }
  }

  /// Phát tin nhắn vừa gửi lên Socket để đối phương nhận realtime
  void emitSendMessage({
    required String receiverId,
    required Map<String, dynamic> message,
  }) {
    if (_socket != null && _socket!.connected) {
      debugPrint('📤 [Socket.IO] Emit send_message tới: $receiverId');
      _socket!.emit('send_message', {
        'receiverId': receiverId,
        'message': message,
      });
    } else {
      debugPrint('⚠️ [Socket.IO] Không thể emit vì chưa kết nối socket');
    }
  }

  /// Đăng ký hàm lắng nghe tin nhắn mới nhận được từ Socket
  void onReceiveMessage(void Function(Map<String, dynamic> data) onMessage) {
    _onReceiveMessageHandler = onMessage;
    _attachReceiveMessageListener();
  }

  /// Hủy đăng ký lắng nghe tin nhắn khi rời màn hình chat
  void offReceiveMessage() {
    _onReceiveMessageHandler = null;
    _socket?.off('receive_message');
  }

  /// Đăng ký hàm lắng nghe cập nhật hồ sơ / ảnh đại diện realtime
  void onProfileUpdated(void Function(Map<String, dynamic> data) onUpdated) {
    _onProfileUpdatedHandler = onUpdated;
    _attachProfileUpdatedListener();
  }

  /// Đăng ký hàm lắng nghe thông báo tài khoản bị đăng nhập ở nơi khác
  void onSessionKicked(void Function(Map<String, dynamic> data) onKicked) {
    _onSessionKickedHandler = onKicked;
    _attachSessionKickedListener();
  }

  /// Đăng ký hàm lắng nghe thông báo mới realtime
  void onNotificationNew(void Function(Map<String, dynamic> data) onNotification) {
    _onNotificationNewHandler = onNotification;
    _attachNotificationNewListener();
  }

  /// Ngắt kết nối socket
  void disconnect() {
    _socket?.off('receive_message');
    _socket?.off('profile_updated');
    _socket?.off('session_kicked');
    _socket?.off('notification:new');
    _onReceiveMessageHandler = null;
    _onProfileUpdatedHandler = null;
    _onSessionKickedHandler = null;
    _onNotificationNewHandler = null;
    _joinedGroupIds.clear();
    _socket?.disconnect();
    _socket?.dispose();
    _socket = null;
    _connectedUserId = null;
    debugPrint('🛑 [Socket.IO] Đã giải phóng Socket');
  }
}
