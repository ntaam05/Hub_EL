import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client_provider.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../achievements/presentation/screens/achievements_screen.dart';
import '../../../adaptive/presentation/screens/adaptive_insights_screen.dart';
import '../../../store/presentation/screens/store_screen.dart';
import '../../../wiki/presentation/screens/wiki_manager_screen.dart';

class AppNotificationItem {
  final int id;
  final String category; // REWARD, LEARNING, STORE, SOCIAL, SYSTEM
  final String type;
  final String title;
  final String message;
  final String? actionUrl;
  final bool isRead;
  final DateTime createdAt;

  const AppNotificationItem({
    required this.id,
    required this.category,
    required this.type,
    required this.title,
    required this.message,
    this.actionUrl,
    required this.isRead,
    required this.createdAt,
  });

  AppNotificationItem copyWith({bool? isRead}) {
    return AppNotificationItem(
      id: id,
      category: category,
      type: type,
      title: title,
      message: message,
      actionUrl: actionUrl,
      isRead: isRead ?? this.isRead,
      createdAt: createdAt,
    );
  }

  factory AppNotificationItem.fromJson(Map<String, dynamic> json) {
    return AppNotificationItem(
      id: (json['id'] as num?)?.toInt() ?? 0,
      category: json['category']?.toString() ?? 'SYSTEM',
      type: json['type']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      message: json['message']?.toString() ?? '',
      actionUrl: json['actionUrl']?.toString(),
      isRead: json['isRead'] == true,
      createdAt: json['createdAt'] != null
          ? DateTime.tryParse(json['createdAt'].toString()) ?? DateTime.now()
          : DateTime.now(),
    );
  }
}

class NotificationsScreen extends StatefulWidget {
  const NotificationsScreen({super.key});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  static const _tabs = [
    (key: 'ALL', label: 'Tất cả'),
    (key: 'REWARD', label: 'Phần thưởng'),
    (key: 'LEARNING', label: 'Học tập'),
    (key: 'STORE', label: 'Cửa hàng'),
    (key: 'SOCIAL', label: 'Xã hội'),
    (key: 'SYSTEM', label: 'Hệ thống'),
  ];

  String _category = 'ALL';
  bool _loading = true;
  String? _error;
  List<AppNotificationItem> _items = const [];
  int _unreadCount = 0;

  @override
  void initState() {
    super.initState();
    _loadNotifications();
  }

  Future<void> _loadNotifications() async {
    setState(() {
      if (_items.isEmpty) _loading = true;
      _error = null;
    });

    final dio = resolveDioClient(context);
    final res = await dio.get<Map<String, dynamic>>(
      ApiEndpoints.notifications,
      queryParameters: {
        'limit': 30,
        if (_category != 'ALL') 'category': _category,
      },
      fromJson: (json) => Map<String, dynamic>.from(json as Map),
    );

    if (!mounted) return;
    if (res is ApiSuccess<Map<String, dynamic>>) {
      final rawItems = (res.data['items'] as List?) ?? const [];
      setState(() {
        _items = rawItems
            .whereType<Map>()
            .map((e) => AppNotificationItem.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        _unreadCount = (res.data['unreadCount'] as num?)?.toInt() ?? 0;
        _loading = false;
      });
    } else if (res is ApiFailure<Map<String, dynamic>>) {
      setState(() {
        _error = res.message;
        _loading = false;
      });
    }
  }

  Future<void> _markAllRead() async {
    if (_unreadCount == 0) return;
    setState(() {
      _items = _items.map((e) => e.copyWith(isRead: true)).toList();
      _unreadCount = 0;
    });
    final dio = resolveDioClient(context);
    await dio.patch(ApiEndpoints.notificationsReadAll);
  }

  Future<void> _openItem(AppNotificationItem item) async {
    if (!item.isRead) {
      setState(() {
        _items = _items.map((e) => e.id == item.id ? e.copyWith(isRead: true) : e).toList();
        _unreadCount = (_unreadCount - 1).clamp(0, 9999);
      });
      final dio = resolveDioClient(context);
      dio.patch(ApiEndpoints.notificationRead(item.id));
    }

    final url = item.actionUrl ?? '';
    if (!mounted || url.isEmpty) return;

    if (url.startsWith('/insights')) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AdaptiveInsightsScreen()));
    } else if (url.startsWith('/store')) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const StoreScreen()));
    } else if (url.startsWith('/wiki')) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const WikiManagerScreen(showAppBar: true)));
    } else if (url.startsWith('/achievements')) {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AchievementsScreen()));
    }
  }

  Future<void> _deleteItem(AppNotificationItem item) async {
    setState(() {
      _items = _items.where((e) => e.id != item.id).toList();
      if (!item.isRead) _unreadCount = (_unreadCount - 1).clamp(0, 9999);
    });
    final dio = resolveDioClient(context);
    await dio.delete(ApiEndpoints.notificationDelete(item.id));
  }

  ({IconData icon, Color color, String label}) _categoryMeta(String cat) {
    switch (cat) {
      case 'REWARD':
        return (icon: LucideIcons.coins, color: AppColors.coin, label: 'Phần thưởng');
      case 'LEARNING':
        return (icon: LucideIcons.graduationCap, color: AppColors.secondary, label: 'Học tập');
      case 'STORE':
        return (icon: LucideIcons.shoppingBag, color: AppColors.success, label: 'Cửa hàng');
      case 'SOCIAL':
        return (icon: LucideIcons.users, color: AppColors.gem, label: 'Xã hội');
      default:
        return (icon: LucideIcons.bell, color: Colors.blueGrey, label: 'Hệ thống');
    }
  }

  String _relativeTime(DateTime dt) {
    final diff = DateTime.now().difference(dt);
    if (diff.inMinutes < 1) return 'Vừa xong';
    if (diff.inMinutes < 60) return '${diff.inMinutes} phút trước';
    if (diff.inHours < 24) return '${diff.inHours} giờ trước';
    if (diff.inDays < 7) return '${diff.inDays} ngày trước';
    return '${dt.day}/${dt.month}/${dt.year}';
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: AppBar(
        title: Row(
          children: [
            const Text(
              'Thông Báo',
              style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
            ),
            if (_unreadCount > 0) ...[
              const SizedBox(width: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                decoration: BoxDecoration(
                  color: AppColors.error.withValues(alpha: 0.16),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '$_unreadCount mới',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                    color: AppColors.error,
                  ),
                ),
              ),
            ],
          ],
        ),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, size: 20),
          onPressed: () => Navigator.of(context).pop(_unreadCount),
        ),
        actions: [
          if (_unreadCount > 0)
            TextButton.icon(
              onPressed: _markAllRead,
              icon: const Icon(LucideIcons.checkCheck, size: 15),
              label: const Text('Đọc hết', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
            ),
        ],
      ),
      body: Column(
        children: [
          // Category filter bar
          Container(
            height: 48,
            color: isDark ? AppColors.darkSurface : Colors.white,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              scrollDirection: Axis.horizontal,
              itemCount: _tabs.length,
              separatorBuilder: (context, index) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final t = _tabs[index];
                final active = _category == t.key;
                return InkWell(
                  onTap: () {
                    setState(() => _category = t.key);
                    _loadNotifications();
                  },
                  borderRadius: BorderRadius.circular(999),
                  child: Container(
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 5),
                    decoration: BoxDecoration(
                      color: active
                          ? AppColors.primary
                          : (isDark ? Colors.white10 : Colors.grey.shade100),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Center(
                      child: Text(
                        t.label,
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                          color: active
                              ? Colors.white
                              : (isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),

          Expanded(
            child: RefreshIndicator(
              onRefresh: _loadNotifications,
              child: _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                      ? Center(
                          child: Padding(
                            padding: const EdgeInsets.all(24),
                            child: Column(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Text(_error!, textAlign: TextAlign.center),
                                const SizedBox(height: 12),
                                ElevatedButton(
                                  onPressed: _loadNotifications,
                                  child: const Text('Thử lại'),
                                ),
                              ],
                            ),
                          ),
                        )
                      : _items.isEmpty
                          ? ListView(
                              padding: const EdgeInsets.all(32),
                              children: [
                                const SizedBox(height: 48),
                                Icon(
                                  LucideIcons.bellOff,
                                  size: 44,
                                  color: isDark ? Colors.white24 : Colors.grey.shade400,
                                ),
                                const SizedBox(height: 12),
                                Text(
                                  'Chưa có thông báo nào',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w800,
                                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
                                  ),
                                ),
                                const SizedBox(height: 6),
                                Text(
                                  'Thông báo về xu thưởng, kết quả báo cáo, gói đã mua, thẻ Wiki hiếm và tiến độ học tập sẽ xuất hiện tại đây.',
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    fontSize: 12.5,
                                    height: 1.45,
                                    color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                                  ),
                                ),
                              ],
                            )
                          : ListView.separated(
                              padding: const EdgeInsets.all(14),
                              itemCount: _items.length,
                              separatorBuilder: (context, index) => const SizedBox(height: 8),
                              itemBuilder: (context, index) {
                                final item = _items[index];
                                final meta = _categoryMeta(item.category);
                                return Container(
                                  decoration: BoxDecoration(
                                    color: !item.isRead
                                        ? AppColors.primary.withValues(alpha: isDark ? 0.14 : 0.06)
                                        : (isDark ? AppColors.darkCard : Colors.white),
                                    borderRadius: BorderRadius.circular(16),
                                    border: Border.all(
                                      color: !item.isRead
                                          ? AppColors.primary.withValues(alpha: 0.35)
                                          : (isDark ? AppColors.darkBorder : AppColors.lightBorder),
                                    ),
                                  ),
                                  child: InkWell(
                                    onTap: () => _openItem(item),
                                    borderRadius: BorderRadius.circular(16),
                                    child: Padding(
                                      padding: const EdgeInsets.all(13),
                                      child: Row(
                                        crossAxisAlignment: CrossAxisAlignment.start,
                                        children: [
                                          Container(
                                            padding: const EdgeInsets.all(9),
                                            decoration: BoxDecoration(
                                              color: meta.color.withValues(alpha: 0.15),
                                              borderRadius: BorderRadius.circular(12),
                                            ),
                                            child: Icon(meta.icon, size: 18, color: meta.color),
                                          ),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment: CrossAxisAlignment.start,
                                              children: [
                                                Row(
                                                  children: [
                                                    Expanded(
                                                      child: Text(
                                                        item.title,
                                                        style: TextStyle(
                                                          fontSize: 13.5,
                                                          fontWeight: FontWeight.w800,
                                                          color: isDark ? Colors.white : AppColors.lightTextPrimary,
                                                        ),
                                                      ),
                                                    ),
                                                    if (!item.isRead)
                                                      Container(
                                                        width: 8,
                                                        height: 8,
                                                        decoration: const BoxDecoration(
                                                          color: AppColors.primary,
                                                          shape: BoxShape.circle,
                                                        ),
                                                      ),
                                                  ],
                                                ),
                                                const SizedBox(height: 4),
                                                Text(
                                                  item.message,
                                                  style: TextStyle(
                                                    fontSize: 12.5,
                                                    height: 1.4,
                                                    color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                                                  ),
                                                ),
                                                const SizedBox(height: 6),
                                                Text(
                                                  '${meta.label} • ${_relativeTime(item.createdAt)}',
                                                  style: TextStyle(
                                                    fontSize: 11,
                                                    color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
                                                  ),
                                                ),
                                              ],
                                            ),
                                          ),
                                          IconButton(
                                            icon: const Icon(LucideIcons.trash2, size: 16, color: Colors.grey),
                                            padding: EdgeInsets.zero,
                                            constraints: const BoxConstraints(minWidth: 28, minHeight: 28),
                                            onPressed: () => _deleteItem(item),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
            ),
          ),
        ],
      ),
    );
  }
}
