import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../domain/entities/adaptive_entities.dart';

class MasteryStyle {
  final String label;
  final String hint;
  final Color color;
  final IconData icon;

  const MasteryStyle({
    required this.label,
    required this.hint,
    required this.color,
    required this.icon,
  });

  static const List<MasteryStatus> order = [
    MasteryStatus.mastered,
    MasteryStatus.learning,
    MasteryStatus.weak,
    MasteryStatus.fresh,
  ];

  static MasteryStyle of(MasteryStatus status) {
    switch (status) {
      case MasteryStatus.mastered:
        return const MasteryStyle(
          label: 'Nắm vững',
          hint: 'Điểm từ 80 trở lên, ổn định qua nhiều lần học',
          color: Color(0xFF0AAC23),
          icon: LucideIcons.circleCheck,
        );
      case MasteryStatus.learning:
        return const MasteryStyle(
          label: 'Đang học',
          hint: 'Đang tiến bộ, chưa đủ để coi là nắm vững',
          color: Color(0xFFFBB315),
          icon: LucideIcons.trendingUp,
        );
      case MasteryStatus.weak:
        return const MasteryStyle(
          label: 'Cần cải thiện',
          hint: 'Điểm dưới 60 hoặc sai liên tiếp nhiều câu',
          color: Color(0xFFDC3C3D),
          icon: LucideIcons.triangleAlert,
        );
      case MasteryStatus.fresh:
        return const MasteryStyle(
          label: 'Chưa đủ dữ liệu',
          hint: 'Cần làm thêm câu hỏi để đánh giá',
          color: Color(0xFF94A3B8),
          icon: LucideIcons.circleDashed,
        );
    }
  }
}

String formatScore(double? value) {
  if (value == null || value.isNaN) return '—';
  final rounded = (value * 10).round() / 10;
  return rounded == rounded.roundToDouble() ? rounded.toStringAsFixed(0) : rounded.toStringAsFixed(1);
}

String formatDelta(double value) {
  final rounded = (value * 10).round() / 10;
  if (rounded == 0) return '0';
  return '${rounded > 0 ? '+' : '−'}${rounded.abs().toStringAsFixed(1)}';
}

Color deltaColor(double value) {
  final rounded = (value * 10).round() / 10;
  if (rounded > 0) return AppColors.success;
  if (rounded < 0) return AppColors.error;
  return AppColors.lightTextMuted;
}

String formatRelativeDate(DateTime? value) {
  if (value == null) return 'Chưa học';
  final now = DateTime.now();
  final today = DateTime(now.year, now.month, now.day);
  final day = DateTime(value.year, value.month, value.day);
  final diff = today.difference(day).inDays;
  if (diff <= 0) return 'Hôm nay';
  if (diff == 1) return 'Hôm qua';
  if (diff < 7) return '$diff ngày trước';
  final d = value.day.toString().padLeft(2, '0');
  final m = value.month.toString().padLeft(2, '0');
  return '$d/$m/${value.year}';
}

class StatusBadge extends StatelessWidget {
  final MasteryStatus status;

  const StatusBadge({super.key, required this.status});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final style = MasteryStyle.of(status);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: style.color.withValues(alpha: isDark ? 0.16 : 0.1),
        borderRadius: AppRadius.borderPill,
        border: Border.all(color: style.color.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(style.icon, size: 12, color: style.color),
          const SizedBox(width: 4),
          Text(
            style.label,
            style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: style.color),
          ),
        ],
      ),
    );
  }
}

class MasteryBar extends StatelessWidget {
  final double score;
  final MasteryStatus status;
  final double height;

  const MasteryBar({super.key, required this.score, required this.status, this.height = 6});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final value = (score.clamp(0, 100)) / 100;
    return ClipRRect(
      borderRadius: AppRadius.borderPill,
      child: SizedBox(
        height: height,
        child: LinearProgressIndicator(
          value: value,
          backgroundColor: isDark ? AppColors.darkInputFill : AppColors.lightInputFill,
          valueColor: AlwaysStoppedAnimation<Color>(MasteryStyle.of(status).color),
        ),
      ),
    );
  }
}
