import 'dart:math';
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_card.dart';
import '../../../../shared/widgets/empty_state_widget.dart';
import '../../../adaptive/presentation/widgets/answer_option_tile.dart';
import '../../../vocabulary/presentation/services/vocabulary_tts_service.dart';
import '../../domain/entities/offline_entities.dart';
import '../widgets/offline_widgets.dart';

enum VocabularyMode { flashcards, quiz }

class VocabularyQuizQuestion {
  final VocabularyEntry entry;
  final List<String> options;
  final int correctIndex;

  const VocabularyQuizQuestion({required this.entry, required this.options, required this.correctIndex});

  static List<VocabularyQuizQuestion> build(List<VocabularyEntry> items, Random random, {int count = 10}) {
    final meanings = items.map((i) => i.meaning.trim()).toSet().toList();
    if (meanings.length < 4) return const [];
    final pool = [...items]..shuffle(random);
    final questions = <VocabularyQuizQuestion>[];
    for (final entry in pool.take(count)) {
      final distractors = meanings.where((m) => m != entry.meaning.trim()).toList()..shuffle(random);
      final options = [entry.meaning.trim(), ...distractors.take(3)]..shuffle(random);
      questions.add(VocabularyQuizQuestion(
        entry: entry,
        options: options,
        correctIndex: options.indexOf(entry.meaning.trim()),
      ));
    }
    return questions;
  }
}

class OfflineVocabularyScreen extends StatefulWidget {
  final SavedVocabulary vocabulary;
  final VocabularyMode mode;
  final VocabularyTtsService? ttsService;
  final Random? random;

  const OfflineVocabularyScreen({
    super.key,
    required this.vocabulary,
    required this.mode,
    this.ttsService,
    this.random,
  });

  @override
  State<OfflineVocabularyScreen> createState() => _OfflineVocabularyScreenState();
}

class _OfflineVocabularyScreenState extends State<OfflineVocabularyScreen> {
  late final VocabularyTtsService _tts = widget.ttsService ?? VocabularyTtsService();
  late final Random _random = widget.random ?? Random.secure();
  late List<VocabularyEntry> _cards = [...widget.vocabulary.items];
  int _index = 0;
  bool _revealed = false;

  late List<VocabularyQuizQuestion> _quiz;
  final Map<int, int> _picked = {};

  @override
  void initState() {
    super.initState();
    _quiz = VocabularyQuizQuestion.build(widget.vocabulary.items, _random);
  }

  @override
  void dispose() {
    _tts.dispose();
    super.dispose();
  }

  void _speak(VocabularyEntry entry) => _tts.speak(entry.word, languageCode: ttsLanguageCode(entry.language));

  void _move(int step) {
    if (_cards.isEmpty) return;
    setState(() {
      _index = (_index + step) % _cards.length;
      if (_index < 0) _index += _cards.length;
      _revealed = false;
    });
  }

  void _shuffle() {
    setState(() {
      _cards = [..._cards]..shuffle(_random);
      _index = 0;
      _revealed = false;
    });
  }

  void _restartQuiz() {
    setState(() {
      _quiz = VocabularyQuizQuestion.build(widget.vocabulary.items, _random);
      _picked.clear();
      _index = 0;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final isQuiz = widget.mode == VocabularyMode.quiz;
    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: AppBar(
        title: Text(isQuiz ? 'TRẮC NGHIỆM TỪ VỰNG' : 'THẺ GHI NHỚ',
            style: const TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0.5,
        actions: [
          if (!isQuiz && _cards.length > 1)
            IconButton(tooltip: 'Xáo trộn', icon: const Icon(LucideIcons.shuffle, size: 19), onPressed: _shuffle),
        ],
      ),
      body: isQuiz ? _buildQuiz(isDark) : _buildFlashcards(isDark),
    );
  }

  Widget _buildFlashcards(bool isDark) {
    if (_cards.isEmpty) {
      return const EmptyStateWidget(
        icon: LucideIcons.languages,
        title: 'Chưa có từ vựng',
        description: 'Hãy tải từ vựng về máy khi có mạng.',
      );
    }
    final entry = _cards[_index];
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final muted = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;

    return Padding(
      padding: AppSpacing.paddingMd,
      child: Column(
        children: [
          Text('${_index + 1}/${_cards.length}', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: muted)),
          AppSpacing.gapV12,
          Expanded(
            child: CustomCard(
              onTap: () => setState(() => _revealed = !_revealed),
              child: SizedBox(
                width: double.infinity,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(entry.word,
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 28, fontWeight: FontWeight.w900, color: primaryText)),
                    if (entry.pos != null) ...[
                      AppSpacing.gapV4,
                      Text(entry.pos!, style: TextStyle(fontSize: 13, fontStyle: FontStyle.italic, color: muted)),
                    ],
                    AppSpacing.gapV8,
                    IconButton(
                      tooltip: 'Phát âm',
                      icon: const Icon(LucideIcons.volume2),
                      color: AppColors.primary,
                      onPressed: () => _speak(entry),
                    ),
                    AppSpacing.gapV16,
                    if (_revealed) ...[
                      Text(entry.meaning,
                          textAlign: TextAlign.center,
                          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: AppColors.primary)),
                      if (entry.englishDesc != null) ...[
                        AppSpacing.gapV8,
                        Text(entry.englishDesc!,
                            textAlign: TextAlign.center, style: TextStyle(fontSize: 13, height: 1.4, color: muted)),
                      ],
                      AppSpacing.gapV12,
                      Text('Từ thẻ: ${entry.cardTitle}', style: TextStyle(fontSize: 12, color: muted)),
                    ] else
                      Text('Chạm để xem nghĩa', style: TextStyle(fontSize: 13, color: muted)),
                  ],
                ),
              ),
            ),
          ),
          AppSpacing.gapV12,
          Row(
            children: [
              Expanded(
                child: CustomButton(
                  text: 'Trước',
                  icon: const Icon(LucideIcons.chevronLeft, size: 16),
                  variant: ButtonVariant.outline,
                  onPressed: _cards.length > 1 ? () => _move(-1) : null,
                ),
              ),
              AppSpacing.gapH12,
              Expanded(
                child: CustomButton(
                  text: 'Tiếp',
                  icon: const Icon(LucideIcons.chevronRight, size: 16),
                  onPressed: _cards.length > 1 ? () => _move(1) : null,
                ),
              ),
            ],
          ),
          AppSpacing.gapV8,
        ],
      ),
    );
  }

  Widget _buildQuiz(bool isDark) {
    if (_quiz.isEmpty) {
      return const EmptyStateWidget(
        icon: LucideIcons.listChecks,
        title: 'Chưa đủ từ vựng',
        description: 'Cần ít nhất 4 từ có nghĩa khác nhau để làm trắc nghiệm.',
      );
    }
    final primaryText = isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary;
    final muted = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;

    if (_index >= _quiz.length) {
      final correct = _quiz.asMap().entries.where((e) => _picked[e.key] == e.value.correctIndex).length;
      return ListView(
        padding: AppSpacing.paddingMd,
        children: [
          CustomCard(
            child: Column(
              children: [
                Text('$correct/${_quiz.length}', style: TextStyle(fontSize: 34, fontWeight: FontWeight.w900, color: primaryText)),
                AppSpacing.gapV4,
                Text('câu trả lời đúng', style: TextStyle(fontSize: 13, color: muted)),
              ],
            ),
          ),
          AppSpacing.gapV12,
          for (var i = 0; i < _quiz.length; i++)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              leading: Icon(
                _picked[i] == _quiz[i].correctIndex ? LucideIcons.circleCheck : LucideIcons.circleX,
                color: _picked[i] == _quiz[i].correctIndex ? AppColors.success : AppColors.error,
                size: 18,
              ),
              title: Text(_quiz[i].entry.word, style: TextStyle(fontWeight: FontWeight.w700, color: primaryText)),
              subtitle: Text(_quiz[i].entry.meaning, style: TextStyle(color: muted)),
            ),
          AppSpacing.gapV12,
          CustomButton(text: 'Làm lượt mới', icon: const Icon(LucideIcons.rotateCw, size: 16), isFullWidth: true, onPressed: _restartQuiz),
          AppSpacing.gapV24,
        ],
      );
    }

    final question = _quiz[_index];
    final picked = _picked[_index];
    return ListView(
      padding: AppSpacing.paddingMd,
      children: [
        LinearProgressIndicator(
          value: (_index + 1) / _quiz.length,
          minHeight: 6,
          borderRadius: AppRadius.borderPill,
          color: AppColors.primary,
          backgroundColor: AppColors.primary.withValues(alpha: 0.12),
        ),
        AppSpacing.gapV8,
        Text('Câu ${_index + 1}/${_quiz.length}', style: TextStyle(fontSize: 13, fontWeight: FontWeight.w700, color: muted)),
        AppSpacing.gapV12,
        CustomCard(
          child: Column(
            children: [
              Text('Nghĩa của từ', style: TextStyle(fontSize: 12, color: muted)),
              AppSpacing.gapV4,
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  Flexible(
                    child: Text(question.entry.word,
                        textAlign: TextAlign.center,
                        style: TextStyle(fontSize: 24, fontWeight: FontWeight.w900, color: primaryText)),
                  ),
                  IconButton(
                    tooltip: 'Phát âm',
                    icon: const Icon(LucideIcons.volume2, size: 20),
                    color: AppColors.primary,
                    onPressed: () => _speak(question.entry),
                  ),
                ],
              ),
            ],
          ),
        ),
        AppSpacing.gapV12,
        for (var i = 0; i < question.options.length; i++)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AnswerOptionTile(
              letter: answerLetter(i),
              text: question.options[i],
              isSelected: picked == i,
              highlight: picked == null
                  ? null
                  : (i == question.correctIndex ? AppColors.success : (picked == i ? AppColors.error : null)),
              onTap: picked == null ? () => setState(() => _picked[_index] = i) : null,
            ),
          ),
        AppSpacing.gapV8,
        CustomButton(
          text: _index == _quiz.length - 1 ? 'Xem kết quả' : 'Câu tiếp theo',
          isFullWidth: true,
          onPressed: picked == null ? null : () => setState(() => _index++),
        ),
      ],
    );
  }
}
