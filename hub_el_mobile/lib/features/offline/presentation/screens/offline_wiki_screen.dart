import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_card.dart';
import '../../../adaptive/presentation/widgets/adaptive_section.dart';
import '../../../adaptive/presentation/widgets/answer_option_tile.dart';
import '../../../vocabulary/presentation/services/vocabulary_tts_service.dart';
import '../../domain/entities/offline_entities.dart';
import '../widgets/offline_widgets.dart';

class OfflineWikiScreen extends StatefulWidget {
  final SavedWikiCard card;
  final VocabularyTtsService? ttsService;

  const OfflineWikiScreen({super.key, required this.card, this.ttsService});

  @override
  State<OfflineWikiScreen> createState() => _OfflineWikiScreenState();
}

class _OfflineWikiScreenState extends State<OfflineWikiScreen> {
  late final VocabularyTtsService _tts = widget.ttsService ?? VocabularyTtsService();
  final Map<int, Object?> _answers = {};
  final Map<int, bool> _checked = {};
  final Map<int, TextEditingController> _controllers = {};

  @override
  void dispose() {
    _tts.dispose();
    for (final c in _controllers.values) {
      c.dispose();
    }
    super.dispose();
  }

  TextEditingController _controllerFor(int index) => _controllers.putIfAbsent(index, TextEditingController.new);

  void _check(int index, LessonQuiz quiz) {
    final answer = quiz.answerMode == LessonAnswerMode.text ? _controllerFor(index).text : _answers[index];
    setState(() {
      _answers[index] = answer;
      _checked[index] = quiz.grade(answer);
    });
  }

  void _reset() {
    setState(() {
      _answers.clear();
      _checked.clear();
      for (final c in _controllers.values) {
        c.clear();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final lesson = widget.card.lesson;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final correct = _checked.values.where((v) => v).length;
    final language = lesson.vocabularies.isEmpty ? null : lesson.vocabularies.first.language;

    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: AppBar(
        title: Text(widget.card.meta.title,
            maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0.5,
      ),
      body: ListView(
        padding: AppSpacing.paddingMd,
        children: [
          const OfflineBanner(
            icon: LucideIcons.cloudOff,
            color: AppColors.info,
            title: 'Chế độ ôn tập offline',
            message: 'Bạn được kiểm tra đáp án ngay. Chế độ này không cộng sao hay phần thưởng.',
          ),
          AppSpacing.gapV12,
          if (lesson.simplifiedText.isNotEmpty) ...[
            AdaptiveSection(
              icon: LucideIcons.bookOpen,
              color: AppColors.info,
              title: 'Bài đọc',
              trailing: IconButton(
                tooltip: 'Nghe bài đọc',
                visualDensity: VisualDensity.compact,
                icon: const Icon(LucideIcons.volume2, size: 18),
                onPressed: () => _tts.speak(lesson.simplifiedText, languageCode: ttsLanguageCode(language)),
              ),
              child: SelectableText(
                lesson.simplifiedText,
                style: TextStyle(fontSize: 14, height: 1.6, color: primaryText),
              ),
            ),
            AppSpacing.gapV12,
          ],
          if (lesson.vocabularies.isNotEmpty) ...[
            AdaptiveSection(
              icon: LucideIcons.languages,
              color: AppColors.secondary,
              title: 'Từ vựng trong bài',
              subtitle: '${lesson.vocabularies.length} từ',
              child: Column(
                children: [
                  for (final v in lesson.vocabularies) _VocabularyRow(item: v, onSpeak: () => _tts.speak(v.word, languageCode: ttsLanguageCode(v.language))),
                ],
              ),
            ),
            AppSpacing.gapV12,
          ],
          if (lesson.quizzes.isNotEmpty) ...[
            Row(
              children: [
                Expanded(
                  child: Text('Câu hỏi ôn tập', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: primaryText)),
                ),
                if (_checked.isNotEmpty)
                  OfflineStatusChip(
                    label: 'Đúng $correct/${lesson.quizzes.length}',
                    color: correct == lesson.quizzes.length ? AppColors.success : AppColors.primary,
                  ),
              ],
            ),
            AppSpacing.gapV8,
            for (var i = 0; i < lesson.quizzes.length; i++) ...[
              _QuizCard(
                index: i,
                quiz: lesson.quizzes[i],
                selected: _answers[i] is int ? _answers[i] as int : null,
                checked: _checked[i],
                controller: lesson.quizzes[i].answerMode == LessonAnswerMode.text ? _controllerFor(i) : null,
                onSelect: (option) => setState(() => _answers[i] = option),
                onCheck: () => _check(i, lesson.quizzes[i]),
              ),
              AppSpacing.gapV12,
            ],
            if (_checked.isNotEmpty)
              CustomButton(
                text: 'Làm lại',
                icon: const Icon(LucideIcons.rotateCw, size: 16),
                variant: ButtonVariant.outline,
                isFullWidth: true,
                onPressed: _reset,
              ),
          ],
          AppSpacing.gapV24,
        ],
      ),
    );
  }
}

class _VocabularyRow extends StatelessWidget {
  final LessonVocabulary item;
  final VoidCallback onSpeak;

  const _VocabularyRow({required this.item, required this.onSpeak});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final muted = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text.rich(
                  TextSpan(children: [
                    TextSpan(text: item.word, style: const TextStyle(fontWeight: FontWeight.w800)),
                    if (item.pos != null) TextSpan(text: '  (${item.pos})', style: TextStyle(fontSize: 12, color: muted)),
                  ]),
                  style: TextStyle(fontSize: 14, color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary),
                ),
                Text(item.meaning,
                    style: TextStyle(fontSize: 13, color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary)),
              ],
            ),
          ),
          IconButton(
            tooltip: 'Phát âm',
            icon: const Icon(LucideIcons.volume2, size: 18),
            color: AppColors.primary,
            onPressed: onSpeak,
          ),
        ],
      ),
    );
  }
}

class _QuizCard extends StatelessWidget {
  final int index;
  final LessonQuiz quiz;
  final int? selected;
  final bool? checked;
  final TextEditingController? controller;
  final ValueChanged<int> onSelect;
  final VoidCallback onCheck;

  const _QuizCard({
    required this.index,
    required this.quiz,
    required this.selected,
    required this.checked,
    required this.controller,
    required this.onSelect,
    required this.onCheck,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final done = checked != null;
    final statusColor = checked == true ? AppColors.success : AppColors.error;
    final isChoice = quiz.answerMode == LessonAnswerMode.choice;
    final correctIndex = isChoice ? quiz.options.indexWhere((o) => quiz.grade(o)) : -1;

    return CustomCard(
      borderColor: done ? statusColor.withValues(alpha: 0.4) : null,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              if (done) ...[
                Icon(checked! ? LucideIcons.circleCheck : LucideIcons.circleX, size: 16, color: statusColor),
                AppSpacing.gapH6,
              ],
              Text('Câu ${index + 1}',
                  style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: done ? statusColor : AppColors.primary)),
            ],
          ),
          AppSpacing.gapV8,
          Text(quiz.question, style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, height: 1.45, color: primaryText)),
          AppSpacing.gapV12,
          if (isChoice)
            for (var i = 0; i < quiz.options.length; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: AnswerOptionTile(
                  letter: answerLetter(i),
                  text: quiz.options[i],
                  isSelected: selected == i,
                  highlight: done ? (i == correctIndex ? AppColors.success : (selected == i ? AppColors.error : null)) : null,
                  onTap: done ? null : () => onSelect(i),
                ),
              )
          else
            TextField(
              controller: controller,
              enabled: !done,
              textInputAction: TextInputAction.done,
              onSubmitted: (_) => onCheck(),
              decoration: InputDecoration(
                hintText: 'Nhập câu trả lời',
                filled: true,
                fillColor: isDark ? AppColors.darkInputFill : AppColors.lightInputFill,
                border: OutlineInputBorder(borderRadius: AppRadius.borderLg, borderSide: BorderSide.none),
                isDense: true,
              ),
            ),
          if (!done) ...[
            AppSpacing.gapV8,
            Align(
              alignment: Alignment.centerRight,
              child: CustomButton(
                text: 'Kiểm tra',
                size: ButtonSize.small,
                onPressed: isChoice && selected == null ? null : onCheck,
              ),
            ),
          ] else ...[
            if (checked == false && !isChoice) ...[
              AppSpacing.gapV8,
              Text('Đáp án: ${quiz.correctAnswers.first}',
                  style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: AppColors.success)),
            ],
            if (quiz.explanation.isNotEmpty) ...[
              AppSpacing.gapV8,
              Container(
                width: double.infinity,
                padding: AppSpacing.paddingMd,
                decoration: BoxDecoration(
                  color: AppColors.info.withValues(alpha: isDark ? 0.14 : 0.07),
                  borderRadius: AppRadius.borderLg,
                ),
                child: Text.rich(
                  TextSpan(children: [
                    const TextSpan(text: 'Giải thích: ', style: TextStyle(fontWeight: FontWeight.w800)),
                    TextSpan(text: quiz.explanation),
                  ]),
                  style: TextStyle(fontSize: 13, height: 1.4, color: primaryText),
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }
}
