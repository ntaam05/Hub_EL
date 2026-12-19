import '../../domain/entities/friend_user_entity.dart';

class FriendUserModel extends FriendUserEntity {
  const FriendUserModel({
    required super.id,
    required super.name,
    super.username,
    super.image,
    super.isOnline,
    super.level,
    super.streak,
    super.friendshipId,
  });

  factory FriendUserModel.fromJson(Map<String, dynamic> json) {
    final rawStreak = json['streak'] ?? json['currentStreak'];
    return FriendUserModel(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? 'Người dùng',
      username: json['username']?.toString(),
      image: json['displayAvatar']?.toString() ??
          json['avatar']?.toString() ??
          json['image']?.toString(),
      isOnline: json['isOnline'] == true || json['isActive'] == true,
      level: (json['level'] is num) ? (json['level'] as num).toInt() : 1,
      streak: (rawStreak is num) ? rawStreak.toInt() : 0,
      friendshipId: (json['friendshipId'] is num) ? (json['friendshipId'] as num).toInt() : null,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'username': username,
      'image': image,
      'isOnline': isOnline,
      'level': level,
      'streak': streak,
      'friendshipId': friendshipId,
    };
  }
}

