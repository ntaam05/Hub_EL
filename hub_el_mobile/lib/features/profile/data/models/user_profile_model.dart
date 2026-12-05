import 'dart:convert';
import '../../domain/entities/user_profile_entity.dart';

class UserProfileModel extends UserProfileEntity {
  const UserProfileModel({
    required super.id,
    super.name,
    super.fullName,
    super.username,
    required super.email,
    super.displayAvatar,
    super.bio,
    super.interests = const [],
    super.socialLinks = const [],
    super.level = 1,
    super.xp = 0,
    super.isPro = false,
    super.role = 'student',
    super.createdAt,
  });

  static List<dynamic>? _decodeListOrJsonString(dynamic raw) {
    if (raw == null) return null;
    if (raw is List) return raw;
    if (raw is String && raw.trim().isNotEmpty) {
      try {
        final decoded = jsonDecode(raw);
        if (decoded is List) return decoded;
      } catch (_) {}
    }
    return null;
  }

  factory UserProfileModel.fromJson(Map<String, dynamic> json) {
    List<String> parsedInterests = [];
    final interestsList = _decodeListOrJsonString(json['interests']);
    if (interestsList != null) {
      parsedInterests = interestsList
          .map((e) => e.toString().trim())
          .where((e) => e.isNotEmpty)
          .toSet()
          .toList();
    }

    List<Map<String, dynamic>> parsedSocialLinks = [];
    final socialLinksList = _decodeListOrJsonString(json['socialLinks']);
    if (socialLinksList != null) {
      for (final item in socialLinksList) {
        if (item is Map) {
          parsedSocialLinks.add(Map<String, dynamic>.from(item));
        } else if (item is String && item.trim().isNotEmpty) {
          parsedSocialLinks.add({'platform': 'link', 'url': item.trim()});
        }
      }
    }

    DateTime? parsedCreatedAt;
    if (json['createdAt'] != null) {
      try {
        parsedCreatedAt = DateTime.parse(json['createdAt'].toString());
      } catch (_) {}
    }

    return UserProfileModel(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString(),
      fullName: json['fullName']?.toString() ?? json['name']?.toString(),
      username: json['username']?.toString(),
      email: json['email']?.toString() ?? '',
      displayAvatar: json['displayAvatar']?.toString() ??
          json['image']?.toString() ??
          json['avatar']?.toString(),
      bio: json['bio']?.toString(),
      interests: parsedInterests,
      socialLinks: parsedSocialLinks,
      level: json['level'] is num ? (json['level'] as num).toInt() : 1,
      xp: json['xp'] is num ? (json['xp'] as num).toInt() : 0,
      isPro: json['isPro'] == true,
      role: json['role']?.toString() ?? 'student',
      createdAt: parsedCreatedAt,
    );
  }

  Map<String, dynamic> toJson() {
    return {
      'id': id,
      'name': name,
      'fullName': fullName,
      'username': username,
      'email': email,
      'displayAvatar': displayAvatar,
      'bio': bio,
      'interests': interests,
      'socialLinks': socialLinks,
      'level': level,
      'xp': xp,
      'isPro': isPro,
      'role': role,
      'createdAt': createdAt?.toIso8601String(),
    };
  }
}

