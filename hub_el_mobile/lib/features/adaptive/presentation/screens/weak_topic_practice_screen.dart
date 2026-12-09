import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_card.dart';
import '../../../../shared/widgets/custom_dialog.dart';
import '../../../../shared/widgets/empty_state_widget.dart';
import '../../../../shared/widgets/error_state_widget.dart';
import '../../../../shared/widgets/loading_widget.dart';
import '../../data/adaptive_dependencies.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../cubit/practice_cubit.dart';
import '../widgets/adaptive_section.dart';
import '../widgets/mastery_style.dart';

const List<String> _letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

class WeakTopicPracticeScreen extends StatelessWidget {
  final List<int>? topicIds;

  const WeakTopicPracticeScreen({super.key, this.topicIds});

  @override
  Widget build(BuildContext context) {
    return BlocProvider(
      create: (ctx) => PracticeCubit(
        repository: AdaptiveDependencies.repositoryOf(ctx),
        topicIds: topicIds,
      )..start(),
      child: const _PracticeView(),
    );
  }
}

class _PracticeView extends StatelessWidget {
  const _PracticeView();

  Future<bool> _confirmLeave(BuildContext context) async {
    var confirmed = false;
    await CustomDialog.show<void>(
      context: context,
      title: 'Rời khỏi bài luyện tập?',
      message: 'Các câu đã chọn sẽ không được lưu. Bạn có chắc muốn thoát?',
      type: DialogType.warning,
      confirmText: 'Thoát',
      cancelText: 'Ở lại',
      isDestructive: true,
      onConfirm: () => confirmed = true,
    );
    return confirmed;
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BlocConsumer<PracticeCubit, PracticeState>(
      listenWhen: (prev, curr) => curr.submitError != null && prev.submitError != curr.submitError,
      listener: (context, state) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(state.submitError!), backgroundColor: AppColors.error),
        );
      },
      builder: (context, state) {
        final guard = state.status == PracticeStatus.answering && state.answeredCount > 0;
        return PopScope(
          canPop: !guard && state.status != PracticeStatus.submitting,
          onPopInvokedWithResult: (didPop, _) async {
            if (didPop || state.status == PracticeStatus.submitting) return;
            final navigator = Navigator.of(context);
            if (await _confirmLeave(context)) navigator.pop();
          },
          child: Scaffold(
            backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
            appBar: AppBar(
              title: const Text('LUYỆN CHỦ ĐỀ YẾU', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
              backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
              elevation: 0.5,
            ),
            body: _buildBody(context, state, isDark),
            bottomNavigationBar: state.status == PracticeStatus.answering || state.status == PracticeStatus.submitting
                ? _SubmitBar(state: state)
                : null,
          ),
        );
      },
    );
  }

  Widget _buildBody(BuildContext context, PracticeState state, bool isDark) {
    switch (state.status) {
      case PracticeStatus.loading:
        return const LoadingWidget(message: 'Đang chọn câu hỏi cho bạn...');
      case PracticeStatus.empty:
        return EmptyStateWidget(
          icon: LucideIcons.target,
          title: 'Chưa có bài luyện tập',
          description: state.errorCode == 'NO_TOPICS'
              ? 'Hiện bạn không có chủ đề nào cần cải thiện. Hãy tiếp tục học chủ đề mới!'
              : 'Chưa có đủ câu hỏi cho chủ đề này. Hãy làm thêm quiz video để hệ thống có câu hỏi luyện tập.',
          actionText: 'Quay lại',
          onAction: () => Navigator.of(context).maybePop(),
        );
      case PracticeStatus.failure:
        return ErrorStateWidget(
          message: state.errorMessage ?? 'Không thể tạo bài luyện tập lúc này.',
          retryText: 'Tạo bài mới',
          onRetry: () => context.read<PracticeCubit>().start(),
        );
      case PracticeStatus.finished:
        return _ResultView(result: state.result!);
      case PracticeStatus.answering:
      case PracticeStatus.submitting:
        return _QuestionList(state: state);
    }
  }
}

class _QuestionList extends StatelessWidget {
  final PracticeState state;

  const _QuestionList({required this.state});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final practice = state.practice!;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    final locked = state.status == PracticeStatus.submitting;

    return ListView(
      padding: AppSpacing.paddingLg,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final topic in practice.topics)
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.12),
                  borderRadius: AppRadius.borderPill,
                ),
                child: Text(topic.name,
                    style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: AppColors.primary)),
              ),
          ],
        ),
        AppSpacing.gapV8,
        Text(
          'Bài luyện tập không cộng EXP hay xu, nhưng giúp cập nhật mức thành thạo của bạn.',
          style: TextStyle(fontSize: 12, color: mutedText),
        ),
        AppSpacing.gapV16,
        for (var i = 0; i < practice.questions.length; i++) ...[
          _QuestionCard(
            index: i,
            question: practice.questions[i],
            selected: state.answers[practice.questions[i].questionId],
            locked: locked,
          ),
          AppSpacing.gapV12,
        ],
      ],
    );
  }
}

class _QuestionCard extends StatelessWidget {
  final int index;
  final PracticeQuestion question;
  final int? selected;
  final bool locked;

  const _QuestionCard({required this.index, required this.question, this.selected, required this.locked});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;

    return CustomCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Text('Câu ${index + 1}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: AppColors.primary)),
              AppSpacing.gapH8,
              Expanded(
                child: Text(question.topicName,
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: mutedText)),
              ),
            ],
          ),
          AppSpacing.gapV8,
          Text(question.questionText,
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, height: 1.45, color: primaryText)),
          AppSpacing.gapV12,
          for (var i = 0; i < question.options.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _OptionTile(
                letter: i < _letters.length ? _letters[i] : '${i + 1}',
                text: question.options[i],
                isSelected: selected == i,
                onTap: locked ? null : () => context.read<PracticeCubit>().selectAnswer(question.questionId, i),
              ),
            ),
        ],
      ),
    );
  }
}

class _OptionTile extends StatelessWidget {
  final String letter;
  final String text;
  final bool isSelected;
  final VoidCallback? onTap;
  final Color? highlight;

  const _OptionTile({required this.letter, required this.text, required this.isSelected, this.onTap, this.highlight});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final accent = highlight ?? AppColors.primary;
    final active = isSelected || highlight != null;
    final border = active ? accent : (isDark ? AppColors.darkBorder : AppColors.lightBorder);
    final background = active
        ? accent.withValues(alpha: isDark ? 0.16 : 0.08)
        : (isDark ? AppColors.darkInputFill : AppColors.lightInputFill);

    return Semantics(
      button: onTap != null,
      selected: isSelected,
      child: InkWell(
        borderRadius: AppRadius.borderLg,
        onTap: onTap,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          decoration: BoxDecoration(
            color: background,
            borderRadius: AppRadius.borderLg,
            border: Border.all(color: border, width: active ? 1.5 : 1),
          ),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 24,
                height: 24,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: active ? accent : Colors.transparent,
                  shape: BoxShape.circle,
                  border: Border.all(color: active ? accent : (isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted)),
                ),
                child: Text(
                  letter,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w800,
                    color: active ? Colors.white : (isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary),
                  ),
                ),
              ),
              AppSpacing.gapH12,
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Text(
                    text,
                    style: TextStyle(
                      fontSize: 14,
                      height: 1.35,
                      color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SubmitBar extends StatelessWidget {
  final PracticeState state;

  const _SubmitBar({required this.state});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final remaining = state.totalQuestions - state.answeredCount;
    return Container(
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkSurface : Colors.white,
        border: Border(top: BorderSide(color: isDark ? AppColors.darkBorder : AppColors.lightBorder)),
      ),
      padding: const EdgeInsets.fromLTRB(16, 10, 16, 10),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            Expanded(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Đã chọn ${state.answeredCount}/${state.totalQuestions}',
                    style: TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w800,
                      color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                    ),
                  ),
                  if (remaining > 0)
                    Text(
                      'Còn $remaining câu chưa trả lời',
                      style: TextStyle(fontSize: 11, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted),
                    ),
                ],
              ),
            ),
            CustomButton(
              text: 'Nộp bài',
              icon: const Icon(LucideIcons.send, size: 16),
              isLoading: state.status == PracticeStatus.submitting,
              onPressed: state.answeredCount == 0 ? null : () => _submit(context, remaining),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _submit(BuildContext context, int remaining) async {
    final cubit = context.read<PracticeCubit>();
    if (remaining > 0) {
      var confirmed = false;
      await CustomDialog.show<void>(
        context: context,
        title: 'Nộp bài khi chưa làm hết?',
        message: 'Còn $remaining câu chưa trả lời. Các câu này sẽ được tính là sai.',
        type: DialogType.warning,
        confirmText: 'Nộp bài',
        cancelText: 'Làm tiếp',
        onConfirm: () => confirmed = true,
      );
      if (!confirmed) return;
    }
    await cubit.submit();
  }
}

class _ResultView extends StatelessWidget {
  final PracticeResult result;

  const _ResultView({required this.result});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;

    return ListView(
      padding: AppSpacing.paddingLg,
      children: [
        CustomCard(
          child: Column(
            children: [
              Text('KẾT QUẢ',
                  style: TextStyle(fontSize: 12, letterSpacing: 1.5, fontWeight: FontWeight.w800, color: mutedText)),
              AppSpacing.gapV8,
              Text('${result.correctCount}/${result.totalQuestions}',
                  style: TextStyle(fontSize: 42, fontWeight: FontWeight.w900, color: primaryText)),
              Text('Đúng ${formatScore(result.scorePercent)}% số câu', style: TextStyle(fontSize: 13, color: mutedText)),
              if (result.alreadySubmitted) ...[
                AppSpacing.gapV8,
                Text('Bài này đã được nộp trước đó. Đây là kết quả đã lưu.',
                    textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: mutedText)),
              ],
              AppSpacing.gapV16,
              CustomButton(
                text: 'Luyện tiếp',
                icon: const Icon(LucideIcons.rotateCcw, size: 16),
                isFullWidth: true,
                onPressed: () => context.read<PracticeCubit>().start(),
              ),
              AppSpacing.gapV8,
              CustomButton(
                text: 'Về trang phân tích',
                variant: ButtonVariant.outline,
                isFullWidth: true,
                onPressed: () => Navigator.of(context).pop(true),
              ),
            ],
          ),
        ),
        if (result.changes.isNotEmpty) ...[
          AppSpacing.gapV16,
          AdaptiveSection(
            icon: LucideIcons.trendingUp,
            color: AppColors.success,
            title: 'Mức thành thạo thay đổi',
            child: Column(
              children: [
                for (final change in result.changes)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(change.name,
                                  style: TextStyle(fontSize: 14, fontWeight: FontWeight.w700, color: primaryText)),
                              AppSpacing.gapV2,
                              Text(
                                '${formatScore(change.scoreBefore)} → ${formatScore(change.scoreAfter)} · đúng ${change.correct}/${change.answered}',
                                style: TextStyle(fontSize: 12, color: mutedText),
                              ),
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(formatDelta(change.delta),
                                style: TextStyle(fontSize: 14, fontWeight: FontWeight.w900, color: deltaColor(change.delta))),
                            AppSpacing.gapV4,
                            StatusBadge(status: change.statusAfter),
                          ],
                        ),
                      ],
                    ),
                  ),
              ],
            ),
          ),
        ],
        AppSpacing.gapV16,
        for (var i = 0; i < result.results.length; i++) ...[
          _ReviewCard(index: i, item: result.results[i]),
          AppSpacing.gapV12,
        ],
        AppSpacing.gapV12,
      ],
    );
  }
}

class _ReviewCard extends StatelessWidget {
  final int index;
  final PracticeQuestionResult item;

  const _ReviewCard({required this.index, required this.item});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final mutedText = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    final statusColor = item.isCorrect ? AppColors.success : AppColors.error;

    return CustomCard(
      borderColor: statusColor.withValues(alpha: 0.4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(item.isCorrect ? LucideIcons.circleCheck : LucideIcons.circleX, size: 16, color: statusColor),
              AppSpacing.gapH6,
              Text('Câu ${index + 1}', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: statusColor)),
              AppSpacing.gapH8,
              Expanded(
                child: Text(item.topicName,
                    maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: mutedText)),
              ),
            ],
          ),
          AppSpacing.gapV8,
          Text(item.questionText,
              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.45, color: primaryText)),
          AppSpacing.gapV12,
          for (var i = 0; i < item.options.length; i++)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: _OptionTile(
                letter: i < _letters.length ? _letters[i] : '${i + 1}',
                text: item.options[i],
                isSelected: item.selectedIndex == i,
                highlight: i == item.correctIndex
                    ? AppColors.success
                    : (item.selectedIndex == i ? AppColors.error : null),
              ),
            ),
          if (item.selectedIndex == null)
            Text('Chưa trả lời', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: mutedText)),
          if (item.explanation != null) ...[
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
                    TextSpan(text: item.explanation),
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
