import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../domain/entities/adaptive_entities.dart';
import 'mastery_style.dart';

class TopicTile extends StatelessWidget {
  final TopicMastery topic;
  final VoidCallback? onTap;

  const TopicTile({super.key, required this.topic, this.onTap});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    return InkWell(
      borderRadius: AppRadius.borderLg,
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 2),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    topic.name,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w700,
                      color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                    ),
                  ),
                ),
                AppSpacing.gapH8,
                Text(
                  formatScore(topic.masteryScore),
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w900,
                    color: MasteryStyle.of(topic.status).color,
                  ),
                ),
                if (onTap != null) ...[
                  AppSpacing.gapH4,
                  Icon(LucideIcons.chevronRight, size: 16, color: muted),
                ],
              ],
            ),
            AppSpacing.gapV8,
            MasteryBar(score: topic.masteryScore, status: topic.status),
            AppSpacing.gapV8,
            Wrap(
              spacing: 8,
              runSpacing: 4,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                StatusBadge(status: topic.status),
                Text(
                  'Đúng ${topic.correctCount}/${topic.attemptsCount} câu · ${formatRelativeDate(topic.lastPracticedAt)}',
                  style: TextStyle(fontSize: 12, color: muted),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
