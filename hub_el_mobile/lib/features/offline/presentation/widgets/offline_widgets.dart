import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../domain/entities/offline_entities.dart';

String formatBytes(int bytes) {
  if (bytes < 1024) return '$bytes B';
  if (bytes < 1024 * 1024) return '${(bytes / 1024).toStringAsFixed(1)} KB';
  return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
}

String formatDay(DateTime value) {
  final local = value.toLocal();
  String two(int n) => n.toString().padLeft(2, '0');
  return '${two(local.day)}/${two(local.month)}/${local.year}';
}

String formatExpiry(DateTime expiresAt, DateTime now) {
  final left = expiresAt.difference(now);
  if (left.isNegative) return 'Đã hết hạn';
  if (left.inDays >= 1) return 'Còn ${left.inDays} ngày';
  if (left.inHours >= 1) return 'Còn ${left.inHours} giờ';
  return 'Sắp hết hạn';
}

String ttsLanguageCode(String? language) {
  final lower = (language ?? '').trim().toLowerCase();
  if (lower.startsWith('ja') || lower.contains('nhật') || lower.contains('japan')) return 'ja-JP';
  if (lower.startsWith('ko') || lower.contains('hàn') || lower.contains('korea')) return 'ko-KR';
  if (lower.startsWith('zh') || lower.contains('trung') || lower.contains('chinese')) return 'zh-CN';
  if (lower.startsWith('fr') || lower.contains('pháp')) return 'fr-FR';
  if (lower.startsWith('de') || lower.contains('đức') || lower.contains('german')) return 'de-DE';
  return 'en-US';
}

class PackStatusStyle {
  final String label;
  final Color color;
  final IconData icon;

  const PackStatusStyle(this.label, this.color, this.icon);

  static PackStatusStyle of(SavedPack saved, DateTime now) {
    if (saved.attempt == null) {
      if (saved.pack.isExpiredAt(now)) return const PackStatusStyle('Hết hạn', AppColors.error, LucideIcons.clockAlert);
      return const PackStatusStyle('Chưa làm', AppColors.primary, LucideIcons.circlePlay);
    }
    switch (saved.syncStatus) {
      case PackSyncStatus.synced:
        return const PackStatusStyle('Đã đồng bộ', AppColors.success, LucideIcons.cloudCheck);
      case PackSyncStatus.rejected:
        return const PackStatusStyle('Không được tính', AppColors.error, LucideIcons.cloudAlert);
      case PackSyncStatus.pending:
      case PackSyncStatus.notStarted:
        return const PackStatusStyle('Chờ đồng bộ', AppColors.warning, LucideIcons.cloudUpload);
    }
  }
}

class OfflineStatusChip extends StatelessWidget {
  final String label;
  final Color color;
  final IconData? icon;

  const OfflineStatusChip({super.key, required this.label, required this.color, this.icon});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.12),
        borderRadius: AppRadius.borderPill,
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 12, color: color),
            AppSpacing.gapH4,
          ],
          Text(label, style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: color)),
        ],
      ),
    );
  }
}

class OfflineBanner extends StatelessWidget {
  final IconData icon;
  final Color color;
  final String title;
  final String message;
  final String? actionText;
  final VoidCallback? onAction;
  final bool isLoading;

  const OfflineBanner({
    super.key,
    required this.icon,
    required this.color,
    required this.title,
    required this.message,
    this.actionText,
    this.onAction,
    this.isLoading = false,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Container(
      width: double.infinity,
      padding: AppSpacing.paddingMd,
      decoration: BoxDecoration(
        color: color.withValues(alpha: isDark ? 0.16 : 0.08),
        borderRadius: AppRadius.borderLg,
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        children: [
          Icon(icon, size: 20, color: color),
          AppSpacing.gapH12,
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w800,
                    color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                  ),
                ),
                AppSpacing.gapV2,
                Text(
                  message,
                  style: TextStyle(
                    fontSize: 12,
                    height: 1.35,
                    color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                  ),
                ),
              ],
            ),
          ),
          if (actionText != null) ...[
            AppSpacing.gapH8,
            CustomButton(
              text: actionText!,
              size: ButtonSize.small,
              variant: ButtonVariant.outline,
              isLoading: isLoading,
              onPressed: onAction,
            ),
          ],
        ],
      ),
    );
  }
}
