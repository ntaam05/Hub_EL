import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/connectivity_service.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../shared/widgets/custom_bottom_nav.dart';
import '../../../../shared/widgets/mobile_header_bar.dart';
import '../../../authentication/domain/entities/user_entity.dart';
import '../../../authentication/presentation/bloc/auth_bloc.dart';
import '../../../authentication/presentation/bloc/auth_event.dart';
import '../../../social/data/services/chat_socket_service.dart';
import 'package:hub_el_mobile/features/learning/domain/entities/video_item_entity.dart';
import '../../../learning/domain/usecases/check_video_link_usecase.dart';
import '../../../learning/presentation/screens/explore_screen.dart';
import '../../../learning/presentation/screens/watch_screen.dart';
import '../../../practice/presentation/screens/practice_screen.dart';
import '../../../courses/presentation/screens/courses_screen.dart';
import '../../../social/presentation/screens/friends_screen.dart';
import '../../../leaderboard/presentation/screens/leaderboard_screen.dart';
import '../../../store/presentation/cubit/store_cubit.dart';
import 'dashboard_screen.dart';

class MainShellScreen extends StatefulWidget {
  final UserEntity user;

  const MainShellScreen({super.key, required this.user});

  @override
  State<MainShellScreen> createState() => _MainShellScreenState();
}

class _MainShellScreenState extends State<MainShellScreen> with WidgetsBindingObserver {
  int _currentTab = 0;
  bool _isSessionKickedDialogShowing = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) {
        _syncConnectivityAndServices();
      }
    });
  }

  Future<void> _syncConnectivityAndServices() async {
    final isOnline = await ConnectivityService.instance.checkNow();
    if (!mounted) return;
    if (isOnline) {
      context.read<StoreCubit>().loadCatalog(showLoading: false);
      _initRealtimeSync();
    } else {
      setState(() {
        _currentTab = 1; // Tự động chuyển sang Góc luyện tập khi mất mạng
      });
    }
  }

  Future<void> _initRealtimeSync() async {
    try {
      final socketService = context.read<ChatSocketService>();
      await socketService.connect(widget.user.id);
      socketService.onProfileUpdated((data) {
        if (!mounted) return;
        context.read<AuthBloc>().add(AuthUserProfileUpdated(
          name: data['name'] as String?,
          fullName: data['fullName'] as String?,
          username: data['username'] as String?,
          avatar: data['avatar'] as String?,
          image: data['image'] as String?,
        ));
      });
      socketService.onSessionKicked((data) {
        if (!mounted || _isSessionKickedDialogShowing) return;
        _isSessionKickedDialogShowing = true;
        final message = data['message']?.toString() ??
            'Tài khoản của bạn vừa được đăng nhập ở thiết bị khác. Vui lòng xác nhận để đăng xuất.';
        showDialog<void>(
          context: context,
          barrierDismissible: false,
          builder: (ctx) => AlertDialog(
            title: const Text('Tài khoản đăng nhập nơi khác'),
            content: Text(message),
            actions: [
              ElevatedButton(
                onPressed: () {
                  Navigator.of(ctx).pop();
                  socketService.disconnect();
                  context.read<AuthBloc>().add(const AuthLogoutRequested());
                },
                child: const Text('Xác nhận'),
              ),
            ],
          ),
        );
      });
    } catch (_) {
      // Bỏ qua nếu môi trường test không cung cấp ChatSocketService / AuthBloc
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && mounted) {
      _checkAndRestoreOnline();
    }
  }

  Future<void> _checkAndRestoreOnline() async {
    final isOnline = await ConnectivityService.instance.checkNow();
    if (!mounted) return;
    if (isOnline) {
      try {
        context.read<ChatSocketService>().connect(widget.user.id);
        context.read<AuthBloc>().add(const AuthUserRefreshed());
        context.read<StoreCubit>().loadCatalog(showLoading: false);
      } catch (_) {}
    }
  }

  void _showOfflineBlockedSnackBar() {
    ScaffoldMessenger.of(context).showSnackBar(
      const SnackBar(
        content: Text('Bạn đang ngoại tuyến. Tính năng này cần kết nối Internet.'),
        backgroundColor: AppColors.warning,
        behavior: SnackBarBehavior.floating,
      ),
    );
  }

  Widget _buildOfflineLockedFeature(bool isDark, String featureName) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Container(
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            color: isDark ? AppColors.darkCard : Colors.white,
            borderRadius: BorderRadius.circular(24),
            border: Border.all(
              color: isDark ? AppColors.darkBorder : AppColors.lightBorder,
            ),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.warning.withValues(alpha: 0.14),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  LucideIcons.wifiOff,
                  size: 36,
                  color: AppColors.warning,
                ),
              ),
              const SizedBox(height: 16),
              Text(
                '$featureName tạm khóa khi ngoại tuyến',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w800,
                  color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Không có kết nối Internet nên các tính năng cần mạng không thể hoạt động. Bạn vẫn có thể dùng Góc Luyện Tập để ôn lại các câu hỏi đã làm.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 13,
                  height: 1.45,
                  color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                ),
              ),
              const SizedBox(height: 20),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  onPressed: () => setState(() => _currentTab = 1),
                  icon: const Icon(LucideIcons.target, size: 18),
                  label: const Text(
                    'Vào Góc Luyện Tập (Offline)',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: AppColors.primary,
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              TextButton.icon(
                onPressed: _checkAndRestoreOnline,
                icon: const Icon(LucideIcons.refreshCw, size: 15),
                label: const Text('Kiểm tra lại kết nối mạng'),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  void didUpdateWidget(covariant MainShellScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.user != widget.user) {
      try {
        context.read<StoreCubit>().syncBalanceFromUser(widget.user);
      } catch (_) {}
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: MobileHeaderBar(
        user: widget.user,
        onSearchSubmitted: (query) {
          if (ConnectivityService.instance.isOffline.value) {
            _showOfflineBlockedSnackBar();
            return;
          }
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) => ExploreScreen(initialQuery: query),
            ),
          );
        },
        onPlayLinkSubmitted: (link) async {
          if (ConnectivityService.instance.isOffline.value) {
            _showOfflineBlockedSnackBar();
            return;
          }
          final checkUseCase = context.read<CheckVideoLinkUseCase>();
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Đang kiểm tra và xác minh link YouTube...'),
              duration: Duration(seconds: 1),
            ),
          );
          final result = await checkUseCase(link);
          if (context.mounted) {
            if (result is ApiSuccess<VideoItemEntity>) {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => WatchScreen(video: result.data),
                ),
              );
            } else if (result is ApiFailure<VideoItemEntity>) {
              ScaffoldMessenger.of(context).showSnackBar(
                SnackBar(
                  content: Text(result.message),
                  backgroundColor: AppColors.error,
                  duration: const Duration(seconds: 4),
                ),
              );
            }
          }
        },
      ),
      body: ValueListenableBuilder<bool>(
        valueListenable: ConnectivityService.instance.isOffline,
        builder: (context, isOffline, _) {
          return Column(
            children: [
              if (isOffline)
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                  color: AppColors.warning.withValues(alpha: 0.16),
                  child: Row(
                    children: [
                      const Icon(LucideIcons.wifiOff, size: 15, color: AppColors.warning),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'Chế độ Ngoại tuyến • Chỉ dùng được Góc Luyện Tập',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: AppColors.warning,
                          ),
                        ),
                      ),
                      GestureDetector(
                        onTap: _checkAndRestoreOnline,
                        child: const Text(
                          'Thử lại',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: AppColors.primary,
                            decoration: TextDecoration.underline,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              Expanded(
                child: IndexedStack(
                  index: _currentTab,
                  children: [
                    // Tab 0: Tổng quan (Dashboard)
                    isOffline
                        ? _buildOfflineLockedFeature(isDark, 'Tổng quan')
                        : DashboardScreen(user: widget.user),

                    // Tab 1: Góc luyện tập (Luôn dùng được khi Offline)
                    const PracticeScreen(),

                    // Tab 2: Khóa học (Courses - FAB)
                    isOffline
                        ? _buildOfflineLockedFeature(isDark, 'Khóa học')
                        : const CoursesScreen(),

                    // Tab 3: Cộng đồng (Social / Friends)
                    isOffline
                        ? _buildOfflineLockedFeature(isDark, 'Cộng đồng')
                        : const FriendsScreen(),

                    // Tab 4: Xếp hạng (Leaderboard)
                    isOffline
                        ? _buildOfflineLockedFeature(isDark, 'Bảng xếp hạng')
                        : const LeaderboardScreen(),
                  ],
                ),
              ),
            ],
          );
        },
      ),
      bottomNavigationBar: CustomBottomNav(
        currentIndex: _currentTab,
        onTabSelected: (index) {
          setState(() {
            _currentTab = index;
          });
        },
      ),
    );
  }
}

