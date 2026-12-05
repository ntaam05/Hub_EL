import '../../domain/entities/friend_request_entity.dart';

class FriendRequestModel extends FriendRequestEntity {
  const FriendRequestModel({
    required super.id,
    required super.userId,
    required super.name,
    super.username,
    super.image,
    super.level,
    super.createdAt,
    required super.isIncoming,
  });

  factory FriendRequestModel.fromJson(Map<String, dynamic> json, {required bool isIncoming}) {
    final int id = (json['id'] is num) ? (json['id'] as num).toInt() : 0;
    final rawNested = isIncoming ? json['sender'] : json['receiver'];
    final Map<String, dynamic>? userMap =
        rawNested is Map ? Map<String, dynamic>.from(rawNested) : null;

    final userId = userMap?['id']?.toString() ??
        (isIncoming ? json['senderId'] : json['receiverId'])?.toString() ??
        json['userId']?.toString() ??
        json['senderId']?.toString() ??
        json['receiverId']?.toString() ??
        '';
    final name = userMap?['name']?.toString() ?? json['name']?.toString() ?? 'Người dùng';
    final username = userMap?['username']?.toString() ?? json['username']?.toString();
    final image = userMap?['displayAvatar']?.toString() ??
        userMap?['avatar']?.toString() ??
        userMap?['image']?.toString() ??
        json['displayAvatar']?.toString() ??
        json['avatar']?.toString() ??
        json['image']?.toString();
    final rawLevel = userMap?['level'] ?? json['level'];
    final level = (rawLevel is num) ? rawLevel.toInt() : 1;

    DateTime? createdAt;
    if (json['createdAt'] != null) {
      createdAt = DateTime.tryParse(json['createdAt'].toString());
    }

    return FriendRequestModel(
      id: id,
      userId: userId,
      name: name,
      username: username,
      image: image,
      level: level,
      createdAt: createdAt,
      isIncoming: isIncoming,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'userId': userId,
      'name': name,
      'username': username,
      'image': image,
      'level': level,
      'createdAt': createdAt?.toIso8601String(),
      'isIncoming': isIncoming,
    };
  }
}

