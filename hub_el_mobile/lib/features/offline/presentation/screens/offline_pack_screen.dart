import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_card.dart';
import '../../../../shared/widgets/custom_dialog.dart';
import '../../../../shared/widgets/empty_state_widget.dart';
import '../../../../shared/widgets/loading_widget.dart';
import '../../../adaptive/presentation/widgets/adaptive_section.dart';
import '../../../adaptive/presentation/widgets/answer_option_tile.dart';
import '../../../adaptive/presentation/widgets/mastery_style.dart';
import '../../data/repositories/offline_repository.dart';
import '../../domain/entities/offline_entities.dart';
import '../cubit/offline_pack_cubit.dart';
import '../widgets/offline_widgets.dart';

class OfflinePackScreen extends StatelessWidget {
  final OfflineRepository repository;
  final String packId;

  const OfflinePackScreen({super.key, required this.repository, required this.packId});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (_) => OfflinePackCubit(repository: repository, packId: packId)..load(),
      child: const _PackView(),
    );
  }
}

class _PackView extends StatelessWidget {
  const _PackView();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BlocConsumer<OfflinePackCubit, OfflinePackState>(
      listenWhen: (prev, curr) => curr.error != null && prev.error != curr.error,
      listener: (context, state) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(state.error!), backgroundColor: AppColors.error),
        );
      },
      builder: (context, state) {
        final answering = state.status == OfflinePackStatus.answering || state.status == OfflinePackStatus.saving;
        return PopScope(
          canPop: !answering || state.answers.isEmpty,
          onPopInvokedWithResult: (didPop, _) async {
            if (didPop) return;
            var leave = false;
            await CustomDialog.show(
              context: context,
              title: 'Rời khỏi bài luyện tập?',
              message: 'Các câu đã chọn sẽ không được lưu. Gói vẫn còn trên máy để làm lại.',
              type: DialogType.warning,
              confirmText: 'Rời đi',
              cancelText: 'Làm tiếp',
              onConfirm: () => leave = true,
            );
            if (leave && context.mounted) Navigator.of(context).pop();
          },
          child: Scaffold(
            backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
            appBar: AppBar(
              title: const Text('LUYỆN TẬP OFFLINE', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
              backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
              elevation: 0.5,
            ),
            body: _body(context, state),
            bottomNavigationBar: answering ? _SubmitBar(state: state) : null,
          ),
        );
      },
    );
  }

  Widget _body(BuildContext context, OfflinePackState state) {
    switch (state.status) {
      case OfflinePackStatus.loading:
        return const LoadingWidget(message: 'Đang mở gói luyện tập...');
      case OfflinePackStatus.missing:
        return const EmptyStateWidget(
          icon: LucideIcons.packageX,
          title: 'Không tìm thấy gói',
          description: 'Gói luyện tập này đã bị xoá khỏi máy.',
        );
      case OfflinePackStatus.expired:
        return EmptyStateWidget(
          icon: LucideIcons.clockAlert,
          title: 'Gói đã hết hạn',
          description: 'Gói chỉ dùng được trong 7 ngày. Hãy xoá gói này và tải gói mới khi có mạng.',
          actionText: 'Quay lại',
          onAction: () => Navigator.of(context).maybePop(),
        );
      case OfflinePackStatus.answering:
      case OfflinePackStatus.saving:
        return _QuestionList(state: state);
      case OfflinePackStatus.finished:
        return _ResultView(state: state);
    }
  }
}

class _QuestionList extends StatelessWidget {
  final OfflinePackState state;

  const _QuestionList({required this.state});

  @override
  Widget build(BuildContext context) {
    final pack = state.saved!.pack;
    final now = context.read<OfflinePackCubit>().repository.clock();
    return ListView(
      padding: AppSpacing.paddingMd,
      children: [
        OfflineBanner(
          icon: LucideIcons.cloudOff,
          color: AppColors.info,
          title: '${pack.questions.length} câu · ${formatExpiry(pack.expiresAt, now)}',
          message: 'Bài được chấm ngay trên máy. Điểm thành thạo cập nhật khi đồng bộ.',
        ),
        AppSpacing.gapV12,
        for (var i = 0; i < pack.questions.length; i++) ...[
          _QuestionCard(
            index: i,
            question: pack.questions[i],
            selected: state.answers[pack.questions[i].questionId],
            enabled: state.status == OfflinePackStatus.answering,
          ),
          AppSpacing.gapV12,
        ],
      ],
    );
  }
}

class _QuestionCard extends StatelessWidget {
  final int index;
  final PackQuestion question;
  final int? selected;
  final bool enabled;

  const _QuestionCard({required this.index, required this.question, required this.selected, required this.enabled});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cubit = context.read<OfflinePackCubit>();
    return CustomCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text('Câu ${index + 1}',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppColors.primary)),
              AppSpacing.gapH8,
              Expanded(
                child: Text(
                  question.topicName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 12, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted),
                ),
              ),
            ],
          ),
          AppSpacing.gapV8,
          Text(
            question.questionText,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              height: 1.45,
              color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
            ),
          ),
          AppSpacing.gapV12,
          for (var i = 0; i < question.options.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: AnswerOptionTile(
                letter: answerLetter(i),
                text: question.options[i],
                isSelected: selected == i,
                onTap: enabled ? () => cubit.selectAnswer(question.questionId, i) : null,
              ),
            ),
        ],
      ),
    );
  }
}

class _SubmitBar extends StatelessWidget {
  final OfflinePackState state;

  const _SubmitBar({required this.state});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final answered = state.answers.length;
    final total = state.totalQuestions;
    return SafeArea(
      child: Container(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
        decoration: BoxDecoration(
          color: isDark ? AppColors.darkSurface : Colors.white,
          border: Border(top: BorderSide(color: isDark ? AppColors.darkBorder : AppColors.lightBorder)),
        ),
        child: Row(
          children: [
            Expanded(
              child: Text(
                'Đã trả lời $answered/$total câu',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                ),
              ),
            ),
            CustomButton(
              text: 'Nộp bài',
              icon: const Icon(LucideIcons.send, size: 16),
              isLoading: state.status == OfflinePackStatus.saving,
              onPressed: answered == 0 || state.status != OfflinePackStatus.answering ? null : () => _submit(context),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _submit(BuildContext context) async {
    final cubit = context.read<OfflinePackCubit>();
    final missing = state.totalQuestions - state.answers.length;
    if (missing > 0) {
      var confirmed = false;
      await CustomDialog.show(
        context: context,
        title: 'Còn $missing câu chưa trả lời',
        message: 'Các câu bỏ trống sẽ được tính là sai. Bạn vẫn muốn nộp bài?',
        type: DialogType.warning,
        confirmText: 'Nộp bài',
        cancelText: 'Làm tiếp',
        onConfirm: () => confirmed = true,
      );
      if (!confirmed) return;
    }
    await cubit.finish();
  }
}

class _ResultView extends StatelessWidget {
  final OfflinePackState state;

  const _ResultView({required this.state});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final saved = state.saved!;
    final attempt = saved.attempt!;
    final cubit = context.read<OfflinePackCubit>();
    final style = PackStatusStyle.of(saved, cubit.repository.clock());
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;

    final syncMessage = switch (saved.syncStatus) {
      PackSyncStatus.synced => 'Máy chủ đã nhận bài. Điểm thành thạo đã được cập nhật.',
      PackSyncStatus.rejected => saved.syncMessage ?? 'Máy chủ không nhận kết quả này.',
      _ => 'Bài sẽ tự gửi khi có mạng. Bạn cũng có thể gửi ngay.',
    };

    return ListView(
      padding: AppSpacing.paddingMd,
      children: [
        CustomCard(
          child: Column(
            children: [
              Text(
                '${attempt.correctCount}/${attempt.totalQuestions}',
                style: TextStyle(fontSize: 34, fontWeight: FontWeight.w900, color: primaryText),
              ),
              AppSpacing.gapV4,
              Text('câu trả lời đúng · ${formatScore(attempt.scorePercent)}%',
                  style: TextStyle(fontSize: 13, color: mutedText)),
            ],
          ),
        ),
        AppSpacing.gapV12,
        OfflineBanner(
          icon: style.icon,
          color: style.color,
          title: style.label,
          message: syncMessage,
          actionText: saved.syncStatus == PackSyncStatus.pending ? 'Gửi ngay' : null,
          isLoading: state.isSyncing,
          onAction: state.isSyncing ? null : cubit.sync,
        ),
        if (saved.changes.isNotEmpty) ...[
          AppSpacing.gapV12,
          AdaptiveSection(
            icon: LucideIcons.trendingUp,
            color: AppColors.primary,
            title: 'Thay đổi điểm thành thạo',
            child: Column(
              children: [
                for (final change in saved.changes)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(
                      children: [
                        Expanded(
                          child: Text(change.name,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 13, color: primaryText)),
                        ),
                        Text(
                          '${formatScore(change.scoreBefore)} → ${formatScore(change.scoreAfter)}',
                          style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: primaryText),
                        ),
                        AppSpacing.gapH8,
                        Text(formatDelta(change.delta),
                            style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: deltaColor(change.delta))),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        AppSpacing.gapV16,
        Text('Xem lại bài làm', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: primaryText)),
        AppSpacing.gapV8,
        for (var i = 0; i < saved.pack.questions.length; i++) ...[
          _ReviewCard(index: i, question: saved.pack.questions[i], selected: attempt.answers[saved.pack.questions[i].questionId]),
          AppSpacing.gapV12,
        ],
        CustomButton(
          text: 'Về kho học offline',
          variant: ButtonVariant.outline,
          isFullWidth: true,
          onPressed: () => Navigator.of(context).maybePop(),
        ),
        AppSpacing.gapV24,
      ],
    );
  }
}

class _ReviewCard extends StatelessWidget {
  final int index;
  final PackQuestion question;
  final int? selected;

  const _ReviewCard({required this.index, required this.question, required this.selected});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    final correct = selected == question.correctIndex;
    final statusColor = correct ? AppColors.success : AppColors.error;

    return CustomCard(
      borderColor: statusColor.withValues(alpha: 0.4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(correct ? LucideIcons.circleCheck : LucideIcons.circleX, size: 16, color: statusColor),
              AppSpacing.gapH6,
              Text('Câu ${index + 1}', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: statusColor)),
              AppSpacing.gapH8,
              Expanded(
                child: Text(question.topicName,
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: mutedText)),
              ),
            ],
          ),
          AppSpacing.gapV8,
          Text(question.questionText,
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.45, color: primaryText)),
          AppSpacing.gapV12,
          for (var i = 0; i < question.options.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: AnswerOptionTile(
                letter: answerLetter(i),
                text: question.options[i],
                isSelected: selected == i,
                highlight: i == question.correctIndex ? AppColors.success : (selected == i ? AppColors.error : null),
              ),
            ),
          if (selected == null)
            Text('Chưa trả lời', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: mutedText)),
          if (question.explanation != null && question.explanation!.isNotEmpty) ...[
            AppSpacing.gapV4,
            Container(
              width: double.infinity,
              padding: AppSpacing.paddingMd,
              decoration: BoxDecoration(
                color: AppColors.info.withValues(alpha: isDark ? 0.14 : 0.07),
                borderRadius: AppRadius.borderLg,
              ),
              child: Text.rich(
                TextSpan(
                  children: [
                    const TextSpan(text: 'Giải thích: ', style: TextStyle(fontWeight: FontWeight.w800)),
                    TextSpan(text: question.explanation),
                  ],
                ),
                style: TextStyle(fontSize: 13, height: 1.4, color: primaryText),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
