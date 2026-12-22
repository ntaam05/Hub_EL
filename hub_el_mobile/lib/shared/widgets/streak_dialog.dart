import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../core/constants/api_endpoints.dart';
import '../../core/network/api_result.dart';
import '../../core/network/connectivity_service.dart';
import '../../core/network/dio_client_provider.dart';
import '../../core/theme/app_colors.dart';
import '../../core/theme/app_spacing.dart';
import '../../core/theme/app_text_styles.dart';
import '../../features/authentication/presentation/bloc/auth_bloc.dart';
import '../../features/authentication/presentation/bloc/auth_event.dart';

class StreakDialog extends StatefulWidget {
  final int streak;
  final int streakFreezes;
  final bool isStudiedToday;

  const StreakDialog({
    super.key,
    required this.streak,
    required this.streakFreezes,
    this.isStudiedToday = true,
  });

  static Future<void> show(
    BuildContext context, {
    required int streak,
    required int streakFreezes,
    bool isStudiedToday = true,
  }) {
    return showDialog(
      context: context,
      builder: (ctx) => StreakDialog(
        streak: streak,
        streakFreezes: streakFreezes,
        isStudiedToday: isStudiedToday,
      ),
    );
  }

  @override
  State<StreakDialog> createState() => _StreakDialogState();
}

class _StreakDialogState extends State<StreakDialog> {
  late int _currentStreak;
  late int _streakFreezes;
  late bool _isStudiedToday;
  int _maxWeeklyFreezes = 2;
  int _lostStreak = 0;
  bool _canRestore = false;
  bool _isLoading = false;
  bool _isRestoring = false;
  String? _statusMessage;
  bool _statusIsError = false;

  @override
  void initState() {
    super.initState();
    _currentStreak = widget.streak;
    _streakFreezes = widget.streakFreezes;
    _isStudiedToday = widget.isStudiedToday;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) _fetchStreakStatus();
    });
  }

  Future<void> _fetchStreakStatus() async {
    if (ConnectivityService.instance.isOffline.value) return;
    setState(() => _isLoading = true);
    try {
      final dio = resolveDioClient(context);
      final res = await dio.get<Map<String, dynamic>>(
        ApiEndpoints.streak,
        fromJson: (json) => Map<String, dynamic>.from(json as Map),
      );
      if (mounted && res is ApiSuccess<Map<String, dynamic>>) {
        final d = res.data;
        setState(() {
          _currentStreak = (d['currentStreak'] as num?)?.toInt() ?? _currentStreak;
          _streakFreezes = (d['streakFreezes'] as num?)?.toInt() ?? _streakFreezes;
          _maxWeeklyFreezes = (d['maxWeeklyFreezes'] as num?)?.toInt() ?? 2;
          _lostStreak = (d['lostStreak'] as num?)?.toInt() ?? 0;
          _isStudiedToday = d['isStudiedToday'] == true;
          _canRestore = d['canRestore'] == true;
        });
      }
    } catch (_) {
      // ignore network error
    } finally {
      if (mounted) setState(() => _isLoading = false);
    }
  }

  Future<void> _handleRestoreStreak() async {
    if (_isRestoring) return;
    setState(() {
      _isRestoring = true;
      _statusMessage = null;
    });
    try {
      final dio = resolveDioClient(context);
      final res = await dio.post<Map<String, dynamic>>(
        ApiEndpoints.streak,
        fromJson: (json) => Map<String, dynamic>.from(json as Map),
      );
      if (!mounted) return;
      if (res is ApiSuccess<Map<String, dynamic>>) {
        final d = res.data;
        final restored = (d['currentStreak'] as num?)?.toInt() ?? _lostStreak;
        setState(() {
          _currentStreak = restored;
          _streakFreezes = (d['streakFreezes'] as num?)?.toInt() ?? (_streakFreezes - 1).clamp(0, 2);
          _lostStreak = 0;
          _isStudiedToday = true;
          _canRestore = false;
          _statusIsError = false;
          _statusMessage =
              'Đã khôi phục chuỗi $restored ngày! Hôm nay giữ nguyên, ngày mai sẽ tăng tiếp.';
        });
        try {
          context.read<AuthBloc>().add(const AuthUserRefreshed());
        } catch (_) {}
      } else if (res is ApiFailure<Map<String, dynamic>>) {
        setState(() {
          _statusIsError = true;
          _statusMessage = res.message;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          _statusIsError = true;
          _statusMessage = 'Lỗi kết nối khi khôi phục streak.';
        });
      }
    } finally {
      if (mounted) setState(() => _isRestoring = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Dialog(
      backgroundColor: isDark ? AppColors.darkCard : Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(16),
        side: BorderSide(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
      ),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 48,
              height: 48,
              decoration: BoxDecoration(
                color: (_isStudiedToday ? AppColors.streak : const Color(0xFF94A3B8))
                    .withValues(alpha: 0.12),
                shape: BoxShape.circle,
              ),
              child: Icon(
                LucideIcons.flame,
                color: _isStudiedToday ? AppColors.streak : const Color(0xFF94A3B8),
                size: 24,
              ),
            ),
            AppSpacing.gapV12,
            Text(
              '$_currentStreak ngày liên tục',
              style: AppTextStyles.h2.copyWith(fontSize: 18, fontWeight: FontWeight.w600),
            ),
            AppSpacing.gapV8,
            Text(
              'Hãy học ít nhất một bài mỗi ngày để duy trì chuỗi học tập rực rỡ của bạn.',
              textAlign: TextAlign.center,
              style: AppTextStyles.bodyMedium.copyWith(
                color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
              ),
            ),
            AppSpacing.gapV16,
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: isDark ? Colors.blue.withValues(alpha: 0.1) : Colors.blue.shade50,
                borderRadius: BorderRadius.circular(16),
                border: Border.all(color: Colors.blue.withValues(alpha: 0.25)),
              ),
              child: Row(
                children: [
                  Container(
                    width: 36,
                    height: 36,
                    decoration: BoxDecoration(
                      color: Colors.blue.shade500,
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: const Icon(LucideIcons.snowflake, color: Colors.white, size: 20),
                  ),
                  AppSpacing.gapH12,
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Khôi phục chuỗi', style: AppTextStyles.labelLarge),
                        Text(
                          'Tối đa $_maxWeeklyFreezes lượt/tuần • Tự cấp lại 0h Thứ 2',
                          style: AppTextStyles.caption.copyWith(
                            color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                  Text(
                    '$_streakFreezes/$_maxWeeklyFreezes',
                    style: AppTextStyles.h2.copyWith(color: Colors.blueAccent, fontSize: 18),
                  ),
                ],
              ),
            ),

            if (_isLoading) ...[
              AppSpacing.gapV12,
              const SizedBox(
                width: 18,
                height: 18,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
            ] else if (_canRestore) ...[
              AppSpacing.gapV12,
              Container(
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: isDark
                      ? Colors.orange.withValues(alpha: 0.12)
                      : Colors.orange.shade50,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(color: Colors.orange.withValues(alpha: 0.3)),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Bạn vừa mất chuỗi $_lostStreak ngày. Dùng 1 lượt để khôi phục đúng chuỗi cũ!',
                      style: AppTextStyles.caption.copyWith(
                        fontWeight: FontWeight.w600,
                        color: isDark ? Colors.orange.shade200 : Colors.orange.shade900,
                      ),
                    ),
                    const SizedBox(height: 10),
                    SizedBox(
                      width: double.infinity,
                      child: ElevatedButton.icon(
                        style: ElevatedButton.styleFrom(
                          backgroundColor: Colors.blue.shade600,
                          foregroundColor: Colors.white,
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(10),
                          ),
                          padding: const EdgeInsets.symmetric(vertical: 10),
                        ),
                        onPressed: _isRestoring ? null : _handleRestoreStreak,
                        icon: _isRestoring
                            ? const SizedBox(
                                width: 14,
                                height: 14,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(LucideIcons.snowflake, size: 16),
                        label: Text(
                          'Khôi phục chuỗi $_lostStreak ngày',
                          style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                        ),
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Hôm nay chuỗi sẽ giữ nguyên và tiếp tục tăng vào ngày mai.',
                      style: AppTextStyles.caption.copyWith(
                        fontSize: 11,
                        color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
                      ),
                    ),
                  ],
                ),
              ),
            ] else if (_lostStreak > 0 && _streakFreezes <= 0) ...[
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: isDark ? Colors.white10 : Colors.grey.shade200,
                    foregroundColor: isDark ? Colors.white38 : Colors.grey.shade500,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    padding: const EdgeInsets.symmetric(vertical: 10),
                  ),
                  onPressed: null,
                  icon: const Icon(LucideIcons.snowflake, size: 16),
                  label: const Text('Hết lượt khôi phục tuần này', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                ),
              ),
              const SizedBox(height: 4),
              Text(
                'Tối đa 2 lượt/tuần • Tự cấp lại vào 0h Thứ 2.',
                textAlign: TextAlign.center,
                style: AppTextStyles.caption.copyWith(
                  color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
                ),
              ),
            ] else ...[
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton.icon(
                  style: ElevatedButton.styleFrom(
                    backgroundColor: isDark ? Colors.white10 : Colors.grey.shade100,
                    foregroundColor: isDark ? Colors.white38 : Colors.grey.shade500,
                    elevation: 0,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    padding: const EdgeInsets.symmetric(vertical: 10),
                  ),
                  onPressed: null,
                  icon: const Icon(LucideIcons.snowflake, size: 16),
                  label: const Text('Chưa có chuỗi bị mất để khôi phục', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
                ),
              ),
            ],

            if (_statusMessage != null) ...[
              const SizedBox(height: 10),
              Text(
                _statusMessage!,
                textAlign: TextAlign.center,
                style: AppTextStyles.caption.copyWith(
                  fontWeight: FontWeight.w600,
                  color: _statusIsError ? AppColors.error : Colors.green.shade600,
                ),
              ),
            ],

            AppSpacing.gapV16,
            SizedBox(
              width: double.infinity,
              child: ElevatedButton(
                style: ElevatedButton.styleFrom(
                  backgroundColor: AppColors.primary,
                  foregroundColor: Colors.white,
                  elevation: 0,
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                  padding: const EdgeInsets.symmetric(vertical: 12),
                ),
                onPressed: () => Navigator.of(context).pop(),
                child: const Text('Đã hiểu', style: TextStyle(fontWeight: FontWeight.w600)),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
