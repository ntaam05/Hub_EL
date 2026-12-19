import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/constants/api_endpoints.dart';
import '../../../../core/network/connectivity_service.dart';
import '../../../../core/network/dio_client_provider.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../data/models/quiz_history_model.dart';

class QuizReviewScreen extends StatefulWidget {
  final QuizHistoryModel attempt;

  const QuizReviewScreen({super.key, required this.attempt});

  @override
  State<QuizReviewScreen> createState() => _QuizReviewScreenState();
}

class _QuizReviewScreenState extends State<QuizReviewScreen> {
  static const List<String> _optionLetters = ['A', 'B', 'C', 'D'];

  int _currentIndex = 0;
  final Map<int, String> _selectedAnswers = {};
  bool _hasSubmitted = false;
  bool _submitting = false;
  bool _syncedAdaptive = false;

  String _getOptionText(Map<String, dynamic> q, String letter) {
    final direct = q['option$letter']?.toString().trim();
    if (direct != null && direct.isNotEmpty) return direct;
    final opts = q['options'];
    if (opts is List) {
      final idx = _optionLetters.indexOf(letter);
      if (idx >= 0 && idx < opts.length) {
        return opts[idx]?.toString().trim() ?? '';
      }
    }
    return '';
  }

  String _getCorrectLetter(Map<String, dynamic> q) {
    final raw = q['correctAnswer']?.toString().trim() ?? 'A';
    final upper = raw.toUpperCase();
    if (_optionLetters.contains(upper)) return upper;
    for (final opt in _optionLetters) {
      if (_getOptionText(q, opt) == raw) return opt;
    }
    return 'A';
  }

  int _calcCorrectCount() {
    final questions = widget.attempt.questions;
    int count = 0;
    for (int i = 0; i < questions.length; i++) {
      final q = Map<String, dynamic>.from(questions[i] as Map);
      if (_selectedAnswers[i] == _getCorrectLetter(q)) {
        count++;
      }
    }
    return count;
  }

  Future<void> _submitReview() async {
    if (_submitting) return;
    setState(() {
      _submitting = true;
      _hasSubmitted = true;
    });

    final ytId = widget.attempt.youtubeUrl?.trim() ?? '';
    final questions = widget.attempt.questions;
    if (ytId.isNotEmpty && questions.isNotEmpty && !ConnectivityService.instance.isOffline.value) {
      try {
        final formattedQuestions = <Map<String, dynamic>>[];
        final verifiedAnswers = <Map<String, dynamic>>[];

        for (int i = 0; i < questions.length; i++) {
          final q = Map<String, dynamic>.from(questions[i] as Map);
          final qId = 'rev-${i + 1}';
          final correctLetter = _getCorrectLetter(q);
          formattedQuestions.add({
            'id': qId,
            'questionText': (q['questionText'] ?? q['question'] ?? '').toString().trim(),
            'optionA': _getOptionText(q, 'A'),
            'optionB': _getOptionText(q, 'B'),
            'optionC': _getOptionText(q, 'C'),
            'optionD': _getOptionText(q, 'D'),
            'correctAnswer': correctLetter,
            if (q['explanation'] != null) 'explanation': q['explanation'].toString(),
          });

          final selected = _selectedAnswers[i];
          if (selected != null) {
            verifiedAnswers.add({
              'questionId': qId,
              'selectedOption': selected,
              'isCorrect': selected == correctLetter,
            });
          }
        }

        if (verifiedAnswers.isNotEmpty) {
          final dioClient = resolveDioClient(context);
          final res = await dioClient.post<Map<String, dynamic>>(
            ApiEndpoints.adaptiveReviewSubmit,
            data: {
              'youtubeVideoId': ytId,
              'questions': formattedQuestions,
              'verifiedAnswers': verifiedAnswers,
            },
            fromJson: (json) => Map<String, dynamic>.from(json as Map),
          );
          if (mounted && res.isSuccess) {
            final recorded = (res.dataOrNull?['recorded'] as num?)?.toInt() ?? 0;
            if (recorded > 0) {
              setState(() => _syncedAdaptive = true);
            }
          }
        }
      } catch (_) {}
    }

    if (mounted) {
      setState(() => _submitting = false);
    }
  }

  void _resetRetry() {
    setState(() {
      _currentIndex = 0;
      _selectedAnswers.clear();
      _hasSubmitted = false;
      _syncedAdaptive = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final questions = widget.attempt.questions;
    final total = questions.length;

    if (total == 0) {
      return Scaffold(
        appBar: AppBar(
          title: const Text('Ôn tập câu hỏi', style: TextStyle(fontWeight: FontWeight.bold)),
        ),
        body: const Center(
          child: Text('Bài tập này không có dữ liệu câu hỏi cũ.', style: TextStyle(color: Colors.grey)),
        ),
      );
    }

    final currentQ = Map<String, dynamic>.from(questions[_currentIndex] as Map);
    final questionText = (currentQ['questionText'] ?? currentQ['question'] ?? 'Câu hỏi').toString();
    final selectedAnswer = _selectedAnswers[_currentIndex];

    final newCorrectCount = _calcCorrectCount();
    final newPercent = total > 0 ? ((newCorrectCount / total) * 100).round() : 0;

    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : const Color(0xFFF8FAFC),
      appBar: AppBar(
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0.5,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'ÔN TẬP & CẢI THIỆN',
              style: TextStyle(fontSize: 13.5, fontWeight: FontWeight.w900, color: AppColors.primary),
            ),
            Text(
              widget.attempt.videoTitle ?? 'Trắc nghiệm',
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 12,
                color: isDark ? Colors.white70 : Colors.black87,
              ),
            ),
          ],
        ),
        actions: [
          Container(
            margin: const EdgeInsets.only(right: 16),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: (_hasSubmitted ? AppColors.primary : AppColors.success).withValues(alpha: 0.15),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(
              children: [
                Icon(
                  _hasSubmitted ? LucideIcons.award : LucideIcons.checkCircle2,
                  color: _hasSubmitted ? AppColors.primary : AppColors.success,
                  size: 14,
                ),
                const SizedBox(width: 4),
                Text(
                  _hasSubmitted
                      ? '$newPercent%'
                      : '${_selectedAnswers.length}/$total',
                  style: TextStyle(
                    color: _hasSubmitted ? AppColors.primary : AppColors.success,
                    fontWeight: FontWeight.bold,
                    fontSize: 13,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            LinearProgressIndicator(
              value: (_currentIndex + 1) / total,
              backgroundColor: isDark ? Colors.white10 : Colors.grey.shade200,
              valueColor: const AlwaysStoppedAnimation<Color>(AppColors.primary),
              minHeight: 4,
            ),

            // Sau khi nộp bài: hiển thị 1 danh sách dài toàn bộ câu hỏi, đáp án đúng/sai và giải thích
            if (_hasSubmitted)
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    // Result summary banner
                    Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 16),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: isDark ? AppColors.darkCard : Colors.white,
                        borderRadius: BorderRadius.circular(18),
                        border: Border.all(color: AppColors.primary.withValues(alpha: 0.4)),
                      ),
                      child: Row(
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                            decoration: BoxDecoration(
                              color: (newPercent >= 80
                                      ? AppColors.success
                                      : newPercent >= 60
                                          ? AppColors.warning
                                          : AppColors.error)
                                  .withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(14),
                            ),
                            child: Text(
                              '$newPercent%',
                              style: TextStyle(
                                fontSize: 20,
                                fontWeight: FontWeight.w900,
                                color: newPercent >= 80
                                    ? AppColors.success
                                    : newPercent >= 60
                                        ? AppColors.warning
                                        : AppColors.error,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Đúng $newCorrectCount / $total câu',
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w800,
                                    color: isDark ? Colors.white : const Color(0xFF0F172A),
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  _submitting
                                      ? 'Đang cập nhật đánh giá...'
                                      : (_syncedAdaptive
                                          ? '✓ Đã đánh giá lại vào Phân tích học tập'
                                          : 'Chi tiết đáp án & giải thích bên dưới'),
                                  style: TextStyle(
                                    fontSize: 11.5,
                                    color: _syncedAdaptive ? AppColors.success : Colors.grey,
                                    fontWeight: _syncedAdaptive ? FontWeight.w600 : FontWeight.normal,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: _resetRetry,
                            child: const Text('Làm lại', style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700)),
                          ),
                        ],
                      ),
                    ),

                    // Danh sách toàn bộ câu hỏi
                    ...List.generate(total, (qIdx) {
                      final q = Map<String, dynamic>.from(questions[qIdx] as Map);
                      final qText = (q['questionText'] ?? q['question'] ?? 'Câu hỏi').toString();
                      final cLetter = _getCorrectLetter(q);
                      final sLetter = _selectedAnswers[qIdx];
                      final isRight = sLetter == cLetter;
                      final qExp = q['explanation']?.toString() ?? '';

                      return Container(
                        margin: const EdgeInsets.only(bottom: 14),
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: isDark ? AppColors.darkCard : Colors.white,
                          borderRadius: BorderRadius.circular(18),
                          border: Border.all(
                            color: (isRight ? AppColors.success : AppColors.error).withValues(alpha: 0.45),
                          ),
                        ),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Container(
                                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                                  decoration: BoxDecoration(
                                    color: (isRight ? AppColors.success : AppColors.error).withValues(alpha: 0.14),
                                    borderRadius: BorderRadius.circular(999),
                                  ),
                                  child: Row(
                                    mainAxisSize: MainAxisSize.min,
                                    children: [
                                      Icon(
                                        isRight ? LucideIcons.checkCircle2 : LucideIcons.xCircle,
                                        size: 13,
                                        color: isRight ? AppColors.success : AppColors.error,
                                      ),
                                      const SizedBox(width: 4),
                                      Text(
                                        'Câu ${qIdx + 1} • ${isRight ? 'Chính xác' : (sLetter == null ? 'Chưa chọn' : 'Chưa chính xác')}',
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          fontWeight: FontWeight.w800,
                                          color: isRight ? AppColors.success : AppColors.error,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Text(
                              qText,
                              style: TextStyle(
                                fontSize: 14.5,
                                fontWeight: FontWeight.w700,
                                height: 1.45,
                                color: isDark ? Colors.white : const Color(0xFF0F172A),
                              ),
                            ),
                            const SizedBox(height: 12),
                            ..._optionLetters.map((letter) {
                              final optText = _getOptionText(q, letter);
                              if (optText.isEmpty) return const SizedBox.shrink();
                              final isSel = sLetter == letter;
                              final isCor = cLetter == letter;

                              Color bColor = isDark ? AppColors.darkBorder : Colors.grey.shade200;
                              Color bg = isDark ? AppColors.darkSurface : Colors.grey.shade50;
                              Color badgeBg = isDark ? Colors.white10 : Colors.grey.shade200;
                              Color badgeTxt = isDark ? Colors.white70 : Colors.black87;

                              if (isCor) {
                                bColor = AppColors.success;
                                bg = AppColors.success.withValues(alpha: isDark ? 0.18 : 0.1);
                                badgeBg = AppColors.success;
                                badgeTxt = Colors.white;
                              } else if (isSel && !isCor) {
                                bColor = AppColors.error;
                                bg = AppColors.error.withValues(alpha: isDark ? 0.18 : 0.1);
                                badgeBg = AppColors.error;
                                badgeTxt = Colors.white;
                              }

                              return Container(
                                margin: const EdgeInsets.only(bottom: 8),
                                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                                decoration: BoxDecoration(
                                  color: bg,
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(
                                    color: bColor,
                                    width: (isCor || isSel) ? 1.5 : 1,
                                  ),
                                ),
                                child: Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Container(
                                      width: 24,
                                      height: 24,
                                      alignment: Alignment.center,
                                      decoration: BoxDecoration(color: badgeBg, shape: BoxShape.circle),
                                      child: Text(
                                        letter,
                                        style: TextStyle(
                                          fontSize: 11.5,
                                          fontWeight: FontWeight.w800,
                                          color: badgeTxt,
                                        ),
                                      ),
                                    ),
                                    const SizedBox(width: 10),
                                    Expanded(
                                      child: Padding(
                                        padding: const EdgeInsets.only(top: 2),
                                        child: Text(
                                          optText,
                                          style: TextStyle(
                                            fontSize: 13.5,
                                            height: 1.38,
                                            fontWeight: (isCor || isSel) ? FontWeight.w700 : FontWeight.w500,
                                            color: isDark ? Colors.white : const Color(0xFF0F172A),
                                          ),
                                        ),
                                      ),
                                    ),
                                    if (isCor)
                                      const Icon(LucideIcons.checkCircle2, color: AppColors.success, size: 18),
                                    if (isSel && !isCor)
                                      const Icon(LucideIcons.xCircle, color: AppColors.error, size: 18),
                                  ],
                                ),
                              );
                            }),
                            if (qExp.isNotEmpty) ...[
                              const SizedBox(height: 6),
                              Container(
                                width: double.infinity,
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: AppColors.primary.withValues(alpha: isDark ? 0.14 : 0.06),
                                  borderRadius: BorderRadius.circular(12),
                                  border: Border.all(color: AppColors.primary.withValues(alpha: 0.25)),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    const Row(
                                      children: [
                                        Icon(LucideIcons.lightbulb, size: 14, color: AppColors.primary),
                                        SizedBox(width: 6),
                                        Text(
                                          'Giải thích',
                                          style: TextStyle(
                                            fontSize: 12.5,
                                            fontWeight: FontWeight.w800,
                                            color: AppColors.primary,
                                          ),
                                        ),
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      qExp,
                                      style: TextStyle(
                                        fontSize: 12.5,
                                        height: 1.45,
                                        color: isDark ? Colors.white70 : Colors.black87,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ],
                        ),
                      );
                    }),

                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: _resetRetry,
                            icon: const Icon(LucideIcons.rotateCw, size: 15),
                            label: const Text('Làm lại lần nữa'),
                            style: OutlinedButton.styleFrom(
                              padding: const EdgeInsets.symmetric(vertical: 13),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: ElevatedButton.icon(
                            onPressed: () => Navigator.of(context).pop(true),
                            icon: const Icon(LucideIcons.check, size: 16),
                            label: const Text('Hoàn tất'),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: AppColors.primary,
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(vertical: 13),
                              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                  ],
                ),
              )
            else ...[
              Expanded(
                child: ListView(
                  padding: const EdgeInsets.all(16),
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                          decoration: BoxDecoration(
                            color: AppColors.primary.withValues(alpha: 0.12),
                            borderRadius: BorderRadius.circular(20),
                          ),
                          child: Text(
                            'Câu ${_currentIndex + 1} / $total',
                            style: const TextStyle(
                              color: AppColors.primary,
                              fontWeight: FontWeight.w800,
                              fontSize: 12,
                            ),
                          ),
                        ),
                        if (selectedAnswer == null)
                          Text(
                            'Chọn đáp án đúng',
                            style: TextStyle(
                              fontSize: 12,
                              color: isDark ? Colors.white54 : Colors.black45,
                            ),
                          ),
                      ],
                    ),
                    AppSpacing.gapV12,

                    // Question card
                    Container(
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: isDark ? AppColors.darkCard : Colors.white,
                        borderRadius: BorderRadius.circular(20),
                        border: Border.all(color: isDark ? AppColors.darkBorder : Colors.grey.shade200),
                      ),
                      child: Text(
                        questionText,
                        style: TextStyle(
                          fontSize: 15.5,
                          fontWeight: FontWeight.bold,
                          height: 1.45,
                          color: isDark ? Colors.white : const Color(0xFF0F172A),
                        ),
                      ),
                    ),
                    AppSpacing.gapV16,

                    // Options A-D
                    ..._optionLetters.map((letter) {
                      final text = _getOptionText(currentQ, letter);
                      if (text.isEmpty) return const SizedBox.shrink();

                      final isSelected = selectedAnswer == letter;
                      final borderColor = isSelected
                          ? AppColors.primary
                          : (isDark ? AppColors.darkBorder : Colors.grey.shade200);
                      final bgColor = isSelected
                          ? AppColors.primary.withValues(alpha: isDark ? 0.18 : 0.08)
                          : (isDark ? AppColors.darkCard : Colors.white);
                      final badgeBg = isSelected
                          ? AppColors.primary
                          : (isDark ? Colors.white10 : Colors.grey.shade100);
                      final badgeText = isSelected
                          ? Colors.white
                          : (isDark ? Colors.white70 : Colors.black87);

                      return Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: InkWell(
                          onTap: () {
                            setState(() {
                              _selectedAnswers[_currentIndex] = letter;
                            });
                          },
                          borderRadius: BorderRadius.circular(16),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 160),
                            padding: const EdgeInsets.all(14),
                            decoration: BoxDecoration(
                              color: bgColor,
                              borderRadius: BorderRadius.circular(16),
                              border: Border.all(
                                color: borderColor,
                                width: isSelected ? 1.8 : 1,
                              ),
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Container(
                                  width: 28,
                                  height: 28,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(color: badgeBg, shape: BoxShape.circle),
                                  child: Text(
                                    letter,
                                    style: TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 12.5,
                                      color: badgeText,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Padding(
                                    padding: const EdgeInsets.only(top: 3),
                                    child: Text(
                                      text,
                                      style: TextStyle(
                                        fontSize: 14,
                                        height: 1.4,
                                        fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                                        color: isDark ? Colors.white : const Color(0xFF0F172A),
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    }),
                  ],
                ),
              ),

              // Bottom action bar while taking quiz
              Container(
                padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.darkSurface : Colors.white,
                  border: Border(top: BorderSide(color: isDark ? AppColors.darkBorder : Colors.grey.shade200)),
                ),
                child: Row(
                  children: [
                    if (_currentIndex > 0)
                      OutlinedButton.icon(
                        onPressed: () => setState(() => _currentIndex--),
                        icon: const Icon(LucideIcons.chevronLeft, size: 16),
                        label: const Text('Trước'),
                        style: OutlinedButton.styleFrom(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                    const Spacer(),
                    if (_currentIndex < total - 1)
                      ElevatedButton.icon(
                        onPressed: () => setState(() => _currentIndex++),
                        icon: const Icon(LucideIcons.chevronRight, size: 16),
                        label: const Text('Tiếp theo'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.primary,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      )
                    else
                      ElevatedButton.icon(
                        onPressed: _selectedAnswers.isEmpty || _submitting ? null : _submitReview,
                        icon: _submitting
                            ? const SizedBox(
                                width: 15,
                                height: 15,
                                child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                              )
                            : const Icon(LucideIcons.checkCircle2, size: 16),
                        label: Text(_submitting
                            ? 'Đang chấm...'
                            : 'Nộp bài (${_selectedAnswers.length}/$total)'),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: AppColors.success,
                          foregroundColor: Colors.white,
                          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
