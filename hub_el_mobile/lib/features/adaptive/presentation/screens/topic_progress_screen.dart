import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_card.dart';
import '../../../../shared/widgets/empty_state_widget.dart';
import '../../../../shared/widgets/error_state_widget.dart';
import '../../../../shared/widgets/loading_widget.dart';
import '../../data/adaptive_dependencies.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../cubit/topic_history_cubit.dart';
import '../widgets/adaptive_section.dart';
import '../widgets/mastery_chart.dart';
import '../widgets/mastery_style.dart';
import 'weak_topic_practice_screen.dart';

class TopicProgressScreen extends StatelessWidget {
  final int topicId;
  final String topicName;

  const TopicProgressScreen({super.key, required this.topicId, required this.topicName});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (ctx) => TopicHistoryCubit(
        repository: AdaptiveDependencies.repositoryOf(ctx),
        topicId: topicId,
      )..load(),
      child: _TopicProgressView(topicId: topicId, topicName: topicName),
    );
  }
}

class _TopicProgressView extends StatelessWidget {
  final int topicId;
  final String topicName;

  const _TopicProgressView({required this.topicId, required this.topicName});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: AppBar(
        title: const Text('TIẾN BỘ CHỦ ĐỀ', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0.5,
      ),
      body: BlocBuilder<TopicHistoryCubit, TopicHistoryState>(
        builder: (context, state) {
          if (state.status == TopicHistoryStatus.loading && state.history == null) {
            return const LoadingWidget(message: 'Đang tải tiến bộ...');
          }
          if (state.status == TopicHistoryStatus.failure || state.history == null) {
            return ErrorStateWidget(
              message: state.errorMessage ?? 'Không thể tải tiến bộ của chủ đề này.',
              onRetry: () => context.read<TopicHistoryCubit>().load(),
            );
          }
          return RefreshIndicator(
            onRefresh: () => context.read<TopicHistoryCubit>().load(),
            child: _buildContent(context, state.history!, isDark),
          );
        },
      ),
    );
  }

  Widget _buildContent(BuildContext context, TopicHistory history, bool isDark) {
    final current = history.current;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    final canPractice = current != null &&
        (current.status == MasteryStatus.weak || current.status == MasteryStatus.learning);

    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      padding: AppSpacing.paddingLg,
      children: [
        CustomCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(history.name.isEmpty ? topicName : history.name,
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: primaryText)),
              if (history.category != null) ...[
                AppSpacing.gapV4,
                Text(history.category!, style: TextStyle(fontSize: 12, color: mutedText)),
              ],
              AppSpacing.gapV12,
              if (current == null)
                const AdaptiveHint('Bạn chưa học chủ đề này.')
              else ...[
                Row(
                  children: [
                    Text(
                      formatScore(current.masteryScore),
                      style: TextStyle(
                        fontSize: 34,
                        fontWeight: FontWeight.w900,
                        color: MasteryStyle.of(current.status).color,
                      ),
                    ),
                    Text(' / 100', style: TextStyle(fontSize: 14, color: mutedText, fontWeight: FontWeight.w600)),
                    const Spacer(),
                    StatusBadge(status: current.status),
                  ],
                ),
                AppSpacing.gapV8,
                MasteryBar(score: current.masteryScore, status: current.status, height: 8),
                AppSpacing.gapV12,
                Row(
                  children: [
                    _Metric(label: 'Câu đã làm', value: '${current.attemptsCount}'),
                    _Metric(label: 'Tỉ lệ đúng', value: '${formatScore(current.correctRate)}%'),
                    _Metric(label: 'Số buổi học', value: '${current.sessionsCount}'),
                  ],
                ),
                AppSpacing.gapV8,
                Text(MasteryStyle.of(current.status).hint, style: TextStyle(fontSize: 12, color: mutedText)),
              ],
            ],
          ),
        ),
        AppSpacing.gapV16,
        AdaptiveSection(
          icon: LucideIcons.chartLine,
          color: AppColors.primary,
          title: 'Biểu đồ tiến bộ',
          subtitle: 'Điểm thành thạo (0–100) sau mỗi lần học.',
          child: history.points.isEmpty
              ? const EmptyStateWidget(
                  icon: LucideIcons.chartLine,
                  title: 'Chưa có lần học nào',
                  description: 'Làm quiz có chủ đề này để thấy tiến bộ của bạn.',
                )
              : Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    MasteryChart(points: history.points),
                    AppSpacing.gapV8,
                    Wrap(
                      spacing: 12,
                      runSpacing: 4,
                      children: [
                        _Legend(color: MasteryStyle.of(MasteryStatus.mastered).color, label: 'Ngưỡng nắm vững 80'),
                        _Legend(color: MasteryStyle.of(MasteryStatus.weak).color, label: 'Ngưỡng cần cải thiện 60'),
                      ],
                    ),
                  ],
                ),
        ),
        if (history.points.isNotEmpty) ...[
          AppSpacing.gapV16,
          AdaptiveSection(
            icon: LucideIcons.history,
            color: AppColors.secondary,
            title: 'Các lần học',
            child: Column(
              children: [
                for (final point in history.points.reversed)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      children: [
                        SizedBox(
                          width: 54,
                          child: Text('Lần ${point.attempt}',
                              style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: primaryText)),
                        ),
                        Expanded(
                          child: Text(
                            '${formatScore(point.scoreBefore)} → ${formatScore(point.scoreAfter)} · ${formatRelativeDate(point.at)}',
                            style: TextStyle(fontSize: 13, color: mutedText),
                          ),
                        ),
                        Text(
                          formatDelta(point.delta),
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: deltaColor(point.delta)),
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (canPractice) ...[
          AppSpacing.gapV16,
          CustomButton(
            text: 'Luyện chủ đề này',
            icon: const Icon(LucideIcons.dumbbell, size: 16),
            isFullWidth: true,
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute(builder: (_) => WeakTopicPracticeScreen(topicIds: [topicId])),
            ),
          ),
        ],
        AppSpacing.gapV24,
      ],
    );
  }
}

class _Metric extends StatelessWidget {
  final String label;
  final String value;

  const _Metric({required this.label, required this.value});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(value,
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.w800,
                color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
              )),
          Text(label,
              style: TextStyle(fontSize: 11, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted)),
        ],
      ),
    );
  }
}

class _Legend extends StatelessWidget {
  final Color color;
  final String label;

  const _Legend({required this.color, required this.label});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(width: 14, height: 2, color: color),
        const SizedBox(width: 6),
        Text(label, style: TextStyle(fontSize: 11, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted)),
      ],
    );
  }
}
