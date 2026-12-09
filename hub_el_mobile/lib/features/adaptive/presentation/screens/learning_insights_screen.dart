import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_card.dart';
import '../../../../shared/widgets/empty_state_widget.dart';
import '../../../../shared/widgets/error_state_widget.dart';
import '../../../../shared/widgets/loading_widget.dart';
import '../../../learning/domain/entities/video_item_entity.dart';
import '../../../learning/domain/usecases/check_video_link_usecase.dart';
import '../../../learning/presentation/screens/watch_screen.dart';
import '../../../offline/data/offline_dependencies.dart';
import '../../../offline/presentation/screens/offline_library_screen.dart';
import '../../data/adaptive_dependencies.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../cubit/insights_cubit.dart';
import '../cubit/insights_state.dart';
import '../widgets/adaptive_section.dart';
import '../widgets/mastery_style.dart';
import '../widgets/topic_tile.dart';
import 'topic_progress_screen.dart';
import 'weak_topic_practice_screen.dart';

class LearningInsightsScreen extends StatelessWidget {
  const LearningInsightsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (ctx) => InsightsCubit(repository: AdaptiveDependencies.repositoryOf(ctx))..load(),
      child: const _InsightsView(),
    );
  }
}

class _InsightsView extends StatelessWidget {
  const _InsightsView();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BlocConsumer<InsightsCubit, InsightsState>(
      listenWhen: (prev, curr) =>
          curr.status == InsightsStatus.success && curr.errorMessage != null && prev.errorMessage != curr.errorMessage,
      listener: (context, state) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(state.errorMessage!), backgroundColor: AppColors.error),
        );
      },
      builder: (context, state) {
        return Scaffold(
          backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
          appBar: AppBar(
            title: const Text('PHÂN TÍCH HỌC TẬP', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
            backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
            elevation: 0.5,
            actions: [
              IconButton(
                tooltip: 'Tải lại',
                icon: const Icon(LucideIcons.rotateCw, size: 19),
                onPressed: state.status == InsightsStatus.loading ? null : () => context.read<InsightsCubit>().load(),
              ),
            ],
          ),
          body: _buildBody(context, state),
        );
      },
    );
  }

  Widget _buildBody(BuildContext context, InsightsState state) {
    switch (state.status) {
      case InsightsStatus.initial:
      case InsightsStatus.loading:
        return const LoadingWidget(message: 'Đang phân tích kết quả học tập...');
      case InsightsStatus.disabled:
        return const EmptyStateWidget(
          icon: LucideIcons.brainCircuit,
          title: 'Tính năng chưa được bật',
          description: 'Phân tích học tập hiện chưa được bật trên máy chủ. Vui lòng quay lại sau.',
        );
      case InsightsStatus.failure:
        return ErrorStateWidget(
          message: state.errorMessage ?? 'Không thể tải dữ liệu phân tích.',
          onRetry: () => context.read<InsightsCubit>().load(),
        );
      case InsightsStatus.success:
        final overview = state.overview!;
        if (overview.isEmpty) {
          return RefreshIndicator(
            onRefresh: () => context.read<InsightsCubit>().refresh(),
            child: ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: const [
                SizedBox(height: 80),
                EmptyStateWidget(
                  icon: LucideIcons.brainCircuit,
                  title: 'Chưa có dữ liệu phân tích',
                  description:
                      'Hãy xem video và làm quiz. Sau mỗi bài, hệ thống sẽ đánh giá mức thành thạo của bạn theo từng chủ đề.',
                ),
              ],
            ),
          );
        }
        return _InsightsContent(state: state);
    }
  }
}

class _InsightsContent extends StatelessWidget {
  final InsightsState state;

  const _InsightsContent({required this.state});

  Future<void> _openPractice(BuildContext context, {List<int>? topicIds}) async {
    final cubit = context.read<InsightsCubit>();
    await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => WeakTopicPracticeScreen(topicIds: topicIds)),
    );
    if (!cubit.isClosed) await cubit.refresh();
  }

  void _openTopic(BuildContext context, int topicId, String name) {
    Navigator.of(context).push(
      MaterialPageRoute(builder: (_) => TopicProgressScreen(topicId: topicId, topicName: name)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final overview = state.overview!;
    final cubit = context.read<InsightsCubit>();
    return NotificationListener<ScrollNotification>(
      onNotification: (notification) {
        if (notification.metrics.extentAfter < 300) cubit.loadMoreTopics();
        return false;
      },
      child: RefreshIndicator(
        onRefresh: cubit.refresh,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: AppSpacing.paddingLg,
          children: [
            _SummaryCard(overview: overview),
            AppSpacing.gapV16,
            _StatusDistribution(overview: overview),
            if (overview.canPractice) ...[
              AppSpacing.gapV16,
              _PracticeBanner(onStart: () => _openPractice(context)),
            ],
            if (state.insight != null) ...[
              AppSpacing.gapV16,
              _InsightCard(insight: state.insight!),
            ],
            if (state.recommendations.isNotEmpty) ...[
              AppSpacing.gapV16,
              _RecommendationsCard(
                recommendations: state.recommendations,
                onPractice: (topicId) => _openPractice(context, topicIds: [topicId]),
              ),
            ],
            AppSpacing.gapV16,
            AdaptiveSection(
              icon: LucideIcons.triangleAlert,
              color: MasteryStyle.of(MasteryStatus.weak).color,
              title: 'Cần cải thiện',
              subtitle: 'Các chủ đề điểm thấp nhất. Bấm vào để xem tiến bộ.',
              child: overview.weakest.isEmpty
                  ? const AdaptiveHint('Chưa có chủ đề nào cần cải thiện. Tiếp tục phát huy!')
                  : Column(
                      children: [
                        for (final topic in overview.weakest)
                          TopicTile(topic: topic, onTap: () => _openTopic(context, topic.topicId, topic.name)),
                      ],
                    ),
            ),
            AppSpacing.gapV16,
            AdaptiveSection(
              icon: LucideIcons.award,
              color: MasteryStyle.of(MasteryStatus.mastered).color,
              title: 'Điểm mạnh',
              subtitle: 'Các chủ đề bạn đang làm tốt nhất.',
              child: overview.strongest.isEmpty
                  ? const AdaptiveHint('Chưa có chủ đề nào đạt mức Đang học hoặc Nắm vững.')
                  : Column(
                      children: [
                        for (final topic in overview.strongest)
                          TopicTile(topic: topic, onTap: () => _openTopic(context, topic.topicId, topic.name)),
                      ],
                    ),
            ),
            if (overview.lastSessionChanges.isNotEmpty) ...[
              AppSpacing.gapV16,
              _LastSessionCard(overview: overview),
            ],
            AppSpacing.gapV16,
            _AllTopicsCard(state: state, onOpen: (topic) => _openTopic(context, topic.topicId, topic.name)),
            AppSpacing.gapV24,
          ],
        ),
      ),
    );
  }
}

class _SummaryCard extends StatelessWidget {
  final AdaptiveOverview overview;

  const _SummaryCard({required this.overview});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: AppSpacing.paddingLg,
      decoration: BoxDecoration(
        gradient: AppColors.primaryGradient,
        borderRadius: AppRadius.border2Xl,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Row(
            children: [
              Icon(LucideIcons.brainCircuit, color: Colors.white, size: 20),
              SizedBox(width: 8),
              Text('Tổng quan', style: TextStyle(color: Colors.white, fontSize: 15, fontWeight: FontWeight.w800)),
            ],
          ),
          AppSpacing.gapV16,
          Row(
            children: [
              _SummaryStat(value: '${overview.topicCount}', label: 'Chủ đề đã học'),
              _SummaryStat(value: formatScore(overview.averageMastery), label: 'Thành thạo trung bình'),
            ],
          ),
          AppSpacing.gapV12,
          Row(
            children: [
              _SummaryStat(value: '${formatScore(overview.correctRate)}%', label: 'Tỉ lệ đúng'),
              _SummaryStat(value: '${overview.attempts}', label: 'Câu đã trả lời'),
            ],
          ),
        ],
      ),
    );
  }
}

class _SummaryStat extends StatelessWidget {
  final String value;
  final String label;

  const _SummaryStat({required this.value, required this.label});

  @override
  Widget build(BuildContext context) {
    return Expanded(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(value, style: const TextStyle(color: Colors.white, fontSize: 24, fontWeight: FontWeight.w900)),
          Text(label, style: TextStyle(color: Colors.white.withValues(alpha: 0.85), fontSize: 12)),
        ],
      ),
    );
  }
}

class _StatusDistribution extends StatelessWidget {
  final AdaptiveOverview overview;

  const _StatusDistribution({required this.overview});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final total = MasteryStyle.order.fold<int>(0, (sum, s) => sum + overview.countOf(s));
    return AdaptiveSection(
      icon: LucideIcons.chartPie,
      color: AppColors.secondary,
      title: 'Số chủ đề theo trạng thái',
      child: Column(
        children: [
          ClipRRect(
            borderRadius: AppRadius.borderPill,
            child: SizedBox(
              height: 10,
              child: total == 0
                  ? ColoredBox(color: isDark ? AppColors.darkInputFill : AppColors.lightInputFill)
                  : Row(
                      children: [
                        for (final status in MasteryStyle.order)
                          if (overview.countOf(status) > 0)
                            Expanded(
                              flex: overview.countOf(status),
                              child: ColoredBox(color: MasteryStyle.of(status).color),
                            ),
                      ],
                    ),
            ),
          ),
          AppSpacing.gapV12,
          for (final status in MasteryStyle.order)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Row(
                children: [
                  Icon(MasteryStyle.of(status).icon, size: 16, color: MasteryStyle.of(status).color),
                  AppSpacing.gapH8,
                  Expanded(
                    child: Text(
                      MasteryStyle.of(status).label,
                      style: TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                      ),
                    ),
                  ),
                  Text(
                    '${overview.countOf(status)}',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _PracticeBanner extends StatefulWidget {
  final VoidCallback onStart;

  const _PracticeBanner({required this.onStart});

  @override
  State<_PracticeBanner> createState() => _PracticeBannerState();
}

class _PracticeBannerState extends State<_PracticeBanner> {
  bool _downloading = false;

  Future<void> _downloadOffline() async {
    setState(() => _downloading = true);
    final messenger = ScaffoldMessenger.of(context);
    final navigator = Navigator.of(context);
    final repository = await OfflineDependencies.open(context);
    final result = repository == null ? null : await repository.downloadPracticePack();
    if (!mounted) return;
    setState(() => _downloading = false);
    messenger.hideCurrentSnackBar();
    switch (result) {
      case ApiSuccess(:final data):
        messenger.showSnackBar(SnackBar(
          content: Text('Đã tải gói ${data.pack.questions.length} câu để làm offline.'),
          backgroundColor: AppColors.success,
          action: SnackBarAction(
            label: 'Mở kho',
            textColor: Colors.white,
            onPressed: () => navigator.push(
              MaterialPageRoute(builder: (_) => OfflineLibraryScreen(repository: repository)),
            ),
          ),
        ));
      case ApiFailure(:final message):
        messenger.showSnackBar(SnackBar(content: Text(message), backgroundColor: AppColors.error));
      case null:
        messenger.showSnackBar(const SnackBar(
          content: Text('Không xác định được tài khoản để lưu gói offline.'),
          backgroundColor: AppColors.error,
        ));
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return CustomCard(
      borderColor: AppColors.primary.withValues(alpha: 0.4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.12),
                  borderRadius: AppRadius.borderLg,
                ),
                child: const Icon(LucideIcons.dumbbell, color: AppColors.primary, size: 22),
              ),
              AppSpacing.gapH12,
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Luyện chủ đề yếu',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                      ),
                    ),
                    AppSpacing.gapV2,
                    Text(
                      'Bộ câu hỏi chọn riêng theo các chủ đề bạn còn yếu.',
                      style: TextStyle(fontSize: 12, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted),
                    ),
                  ],
                ),
              ),
              AppSpacing.gapH8,
              CustomButton(text: 'Bắt đầu', size: ButtonSize.small, onPressed: widget.onStart),
            ],
          ),
          AppSpacing.gapV12,
          CustomButton(
            text: 'Tải gói offline',
            icon: const Icon(LucideIcons.cloudDownload, size: 16),
            variant: ButtonVariant.outline,
            size: ButtonSize.small,
            isFullWidth: true,
            isLoading: _downloading,
            onPressed: _downloading ? null : _downloadOffline,
          ),
        ],
      ),
    );
  }
}

class _InsightCard extends StatelessWidget {
  final LearningInsight insight;

  const _InsightCard({required this.insight});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final secondaryText = isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary;
    return AdaptiveSection(
      icon: LucideIcons.sparkles,
      color: AppColors.gem,
      title: 'Nhận xét của trợ lý học tập',
      subtitle: insight.fromAi
          ? 'AI tổng hợp từ mức thành thạo theo chủ đề của bạn.'
          : 'Nhận xét tự động từ dữ liệu của bạn.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(insight.summary, style: TextStyle(fontSize: 14, height: 1.5, color: primaryText)),
          if (insight.strengths.isNotEmpty) ...[
            AppSpacing.gapV12,
            _Bullets(
              title: 'Điểm mạnh',
              icon: LucideIcons.circleCheck,
              color: MasteryStyle.of(MasteryStatus.mastered).color,
              items: insight.strengths,
            ),
          ],
          if (insight.focus.isNotEmpty) ...[
            AppSpacing.gapV12,
            Text('Cần tập trung',
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: primaryText)),
            AppSpacing.gapV6,
            for (final item in insight.focus)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Container(
                  width: double.infinity,
                  padding: AppSpacing.paddingMd,
                  decoration: BoxDecoration(
                    color: MasteryStyle.of(MasteryStatus.weak).color.withValues(alpha: isDark ? 0.12 : 0.06),
                    borderRadius: AppRadius.borderLg,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (item.topic.isNotEmpty)
                        Text(item.topic,
                            style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: primaryText)),
                      AppSpacing.gapV2,
                      Text(item.advice, style: TextStyle(fontSize: 13, height: 1.4, color: secondaryText)),
                    ],
                  ),
                ),
              ),
          ],
          if (insight.nextSteps.isNotEmpty) ...[
            AppSpacing.gapV4,
            _Bullets(
              title: 'Bước tiếp theo',
              icon: LucideIcons.arrowRight,
              color: AppColors.primary,
              items: insight.nextSteps,
            ),
          ],
          if (insight.stale) ...[
            AppSpacing.gapV8,
            Text(
              'Kết quả học mới nhất sẽ được tổng hợp trong ít phút nữa.',
              style: TextStyle(fontSize: 11, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted),
            ),
          ],
        ],
      ),
    );
  }
}

class _Bullets extends StatelessWidget {
  final String title;
  final IconData icon;
  final Color color;
  final List<String> items;

  const _Bullets({required this.title, required this.icon, required this.color, required this.items});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final secondaryText = isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(title, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: primaryText)),
        AppSpacing.gapV6,
        for (final item in items)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Icon(icon, size: 14, color: color),
                ),
                AppSpacing.gapH8,
                Expanded(child: Text(item, style: TextStyle(fontSize: 13, height: 1.4, color: secondaryText))),
              ],
            ),
          ),
      ],
    );
  }
}

class _RecommendationsCard extends StatelessWidget {
  final List<TopicRecommendation> recommendations;
  final ValueChanged<int> onPractice;

  const _RecommendationsCard({required this.recommendations, required this.onPractice});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    return AdaptiveSection(
      icon: LucideIcons.lightbulb,
      color: AppColors.warning,
      title: 'Gợi ý cho bạn',
      subtitle: 'Bài học được chọn theo các chủ đề bạn còn yếu.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (var i = 0; i < recommendations.length; i++) ...[
            if (i > 0) Divider(height: 24, color: isDark ? AppColors.darkDivider : AppColors.lightDivider),
            Row(
              children: [
                Expanded(
                  child: Text(recommendations[i].name,
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w800, color: primaryText)),
                ),
                StatusBadge(status: recommendations[i].status),
              ],
            ),
            if (recommendations[i].reason.isNotEmpty) ...[
              AppSpacing.gapV4,
              Text(recommendations[i].reason, style: TextStyle(fontSize: 12, color: mutedText)),
            ],
            AppSpacing.gapV8,
            if (recommendations[i].videos.isEmpty)
              const AdaptiveHint('Chưa có video nào trong hệ thống cho chủ đề này.')
            else
              for (final video in recommendations[i].videos) _VideoTile(video: video),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () => onPractice(recommendations[i].topicId),
                icon: const Icon(LucideIcons.dumbbell, size: 15),
                label: const Text('Luyện chủ đề này'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _VideoTile extends StatefulWidget {
  final RecommendedVideo video;

  const _VideoTile({required this.video});

  @override
  State<_VideoTile> createState() => _VideoTileState();
}

class _VideoTileState extends State<_VideoTile> {
  bool _opening = false;

  Future<void> _open() async {
    if (_opening) return;
    CheckVideoLinkUseCase? checkLink;
    try {
      checkLink = context.read<CheckVideoLinkUseCase>();
    } catch (_) {
      checkLink = null;
    }
    if (checkLink == null) return;

    setState(() => _opening = true);
    final result = await checkLink('https://www.youtube.com/watch?v=${widget.video.youtubeId}');
    if (!mounted) return;
    setState(() => _opening = false);

    switch (result) {
      case ApiSuccess<VideoItemEntity>(:final data):
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => WatchScreen(video: data)));
      case ApiFailure<VideoItemEntity>(:final message):
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(message), backgroundColor: AppColors.error),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final video = widget.video;
    final kindLabel = switch (video.kind) {
      RecommendedVideoKind.review => 'Xem lại',
      RecommendedVideoKind.fresh => 'Bài mới',
      RecommendedVideoKind.external => 'YouTube',
    };
    final kindIcon = switch (video.kind) {
      RecommendedVideoKind.review => LucideIcons.rotateCcw,
      RecommendedVideoKind.fresh => LucideIcons.circlePlay,
      RecommendedVideoKind.external => LucideIcons.globe,
    };

    return InkWell(
      borderRadius: AppRadius.borderLg,
      onTap: _opening ? null : _open,
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            ClipRRect(
              borderRadius: AppRadius.borderMd,
              child: SizedBox(
                width: 112,
                height: 63,
                child: Stack(
                  fit: StackFit.expand,
                  children: [
                    if (video.thumbnailUrl != null)
                      Image.network(
                        video.thumbnailUrl!,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => ColoredBox(
                          color: isDark ? AppColors.darkInputFill : AppColors.lightInputFill,
                          child: const Icon(LucideIcons.circlePlay, size: 24, color: Colors.grey),
                        ),
                      )
                    else
                      ColoredBox(
                        color: isDark ? AppColors.darkInputFill : AppColors.lightInputFill,
                        child: const Icon(LucideIcons.circlePlay, size: 24, color: Colors.grey),
                      ),
                    if (_opening)
                      const ColoredBox(
                        color: Colors.black45,
                        child: Center(
                          child: SizedBox(
                            width: 20,
                            height: 20,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
            ),
            AppSpacing.gapH12,
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Icon(kindIcon, size: 12, color: AppColors.primary),
                      const SizedBox(width: 4),
                      Text(kindLabel,
                          style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: AppColors.primary)),
                    ],
                  ),
                  AppSpacing.gapV2,
                  Text(
                    video.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                    ),
                  ),
                  if (video.reason.isNotEmpty)
                    Text(
                      video.reason,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(fontSize: 11, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _LastSessionCard extends StatelessWidget {
  final AdaptiveOverview overview;

  const _LastSessionCard({required this.overview});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    return AdaptiveSection(
      icon: LucideIcons.history,
      color: AppColors.secondary,
      title: 'Sau lần học gần nhất',
      subtitle: formatRelativeDate(overview.lastSessionAt),
      child: Column(
        children: [
          for (final change in overview.lastSessionChanges)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 6),
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(change.name, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: primaryText)),
                        Text('${formatScore(change.scoreBefore)} → ${formatScore(change.scoreAfter)}',
                            style: TextStyle(fontSize: 12, color: mutedText)),
                      ],
                    ),
                  ),
                  Text(formatDelta(change.delta),
                      style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: deltaColor(change.delta))),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _AllTopicsCard extends StatelessWidget {
  final InsightsState state;
  final ValueChanged<TopicMastery> onOpen;

  const _AllTopicsCard({required this.state, required this.onOpen});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cubit = context.read<InsightsCubit>();
    final filters = <MasteryStatus?>[null, ...MasteryStyle.order];

    return AdaptiveSection(
      icon: LucideIcons.listChecks,
      color: AppColors.primary,
      title: 'Tất cả chủ đề',
      trailing: PopupMenuButton<TopicSort>(
        tooltip: 'Sắp xếp',
        initialValue: state.topicSort,
        onSelected: cubit.changeSort,
        icon: Icon(LucideIcons.arrowUpDown, size: 18, color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary),
        itemBuilder: (_) => [
          for (final sort in TopicSort.values) PopupMenuItem(value: sort, child: Text(sort.label)),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: [
                for (final filter in filters)
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: ChoiceChip(
                      label: Text(filter == null ? 'Tất cả' : MasteryStyle.of(filter).label),
                      selected: state.topicFilter == filter,
                      onSelected: (_) => cubit.changeFilter(filter),
                      labelStyle: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: state.topicFilter == filter
                            ? Colors.white
                            : (isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary),
                      ),
                      selectedColor: AppColors.primary,
                      showCheckmark: false,
                      visualDensity: VisualDensity.compact,
                    ),
                  ),
              ],
            ),
          ),
          AppSpacing.gapV4,
          Text(
            'Sắp xếp: ${state.topicSort.label}',
            style: TextStyle(fontSize: 11, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted),
          ),
          AppSpacing.gapV4,
          if (state.topics.isEmpty && !state.isTopicsLoading)
            AdaptiveHint(state.topicsError ?? 'Không có chủ đề nào ở trạng thái này.')
          else
            for (final topic in state.topics) TopicTile(topic: topic, onTap: () => onOpen(topic)),
          if (state.isTopicsLoading)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 12),
              child: Center(child: SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5))),
            )
          else if (state.topicsError != null && state.topics.isNotEmpty)
            Center(
              child: TextButton(onPressed: cubit.loadMoreTopics, child: const Text('Thử tải thêm')),
            ),
        ],
      ),
    );
  }
}
