import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client_provider.dart';
import '../../../../core/theme/app_colors.dart';
import '../../data/adaptive_repository.dart';
import '../../data/models/adaptive_models.dart';

class AdaptivePracticeScreen extends StatefulWidget {
  final List<int>? topicIds;
  final String? topicTitle;

  const AdaptivePracticeScreen({
    super.key,
    this.topicIds,
    this.topicTitle,
  });

  @override
  State<AdaptivePracticeScreen> createState() => _AdaptivePracticeScreenState();
}

class _AdaptivePracticeScreenState extends State<AdaptivePracticeScreen> {
  late final AdaptiveRepository _repo;
  bool _loading = true;
  bool _submitting = false;
  String? _error;

  AdaptivePracticeSet? _practiceSet;
  AdaptivePracticeResult? _result;
  final Map<int, int> _selectedAnswers = {};
  int _currentIndex = 0;

  @override
  void initState() {
    super.initState();
    _repo = AdaptiveRepository(resolveDioClient(context));
    _loadPractice();
  }

  Future<void> _loadPractice() async {
    setState(() {
      _loading = true;
      _error = null;
      _result = null;
      _selectedAnswers.clear();
      _currentIndex = 0;
    });

    final res = await _repo.createPractice(topicIds: widget.topicIds, size: 10);
    if (!mounted) return;
    if (res is ApiSuccess<AdaptivePracticeSet>) {
      setState(() {
        _practiceSet = res.data;
        _loading = false;
      });
    } else if (res is ApiFailure<AdaptivePracticeSet>) {
      setState(() {
        _error = res.message;
        _loading = false;
      });
    }
  }

  Future<void> _submitPractice() async {
    final set = _practiceSet;
    if (set == null || _submitting) return;

    setState(() => _submitting = true);
    final answers = set.questions.map((q) {
      return {
        'questionId': q.questionId,
        'selectedIndex': _selectedAnswers[q.questionId],
      };
    }).toList();

    final res = await _repo.submitPractice(
      practiceToken: set.practiceToken,
      answers: answers,
    );
    if (!mounted) return;

    if (res is ApiSuccess<AdaptivePracticeResult>) {
      setState(() {
        _result = res.data;
        _submitting = false;
      });
    } else if (res is ApiFailure<AdaptivePracticeResult>) {
      setState(() => _submitting = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.message),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final title = widget.topicTitle != null
        ? 'Ôn tập: ${widget.topicTitle}'
        : 'Luyện Tập Thích Ứng';

    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: AppBar(
        title: Text(
          title,
          style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
          overflow: TextOverflow.ellipsis,
        ),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, size: 20),
          onPressed: () => Navigator.of(context).pop(_result != null),
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? _buildError(isDark)
              : _result != null
                  ? _buildResultView(isDark, _result!)
                  : _buildQuizView(isDark, _practiceSet!),
    );
  }

  Widget _buildError(bool isDark) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: AppColors.warning.withValues(alpha: 0.14),
                shape: BoxShape.circle,
              ),
              child: const Icon(LucideIcons.alertTriangle, size: 32, color: AppColors.warning),
            ),
            const SizedBox(height: 14),
            Text(
              _error ?? 'Không thể tạo bài luyện tập.',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 14,
                height: 1.4,
                color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
              ),
            ),
            const SizedBox(height: 18),
            ElevatedButton.icon(
              onPressed: _loadPractice,
              icon: const Icon(LucideIcons.refreshCw, size: 16),
              label: const Text('Thử lại'),
              style: ElevatedButton.styleFrom(
                backgroundColor: AppColors.primary,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildQuizView(bool isDark, AdaptivePracticeSet set) {
    final questions = set.questions;
    if (questions.isEmpty) {
      return _buildError(isDark);
    }

    final q = questions[_currentIndex];
    final selected = _selectedAnswers[q.questionId];
    final answeredCount = _selectedAnswers.length;
    final progress = (_currentIndex + 1) / questions.length;

    return Column(
      children: [
        // Top progress bar & composition pills
        Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
          color: isDark ? AppColors.darkSurface : Colors.white,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    'Câu ${_currentIndex + 1} / ${questions.length}',
                    style: TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w700,
                      color: isDark ? Colors.white : AppColors.lightTextPrimary,
                    ),
                  ),
                  Text(
                    'Đã chọn $answeredCount/${questions.length}',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                      color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(999),
                child: LinearProgressIndicator(
                  value: progress,
                  minHeight: 6,
                  backgroundColor: isDark ? Colors.white12 : Colors.grey.shade200,
                  valueColor: const AlwaysStoppedAnimation<Color>(AppColors.primary),
                ),
              ),
              if (q.topicName != null && q.topicName!.isNotEmpty) ...[
                const SizedBox(height: 10),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    q.topicName!,
                    style: TextStyle(
                      fontSize: 11.5,
                      fontWeight: FontWeight.w700,
                      color: isDark ? AppColors.primaryLight : AppColors.primary,
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),

        // Question & Options
        Expanded(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(18),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.darkCard : Colors.white,
                    borderRadius: BorderRadius.circular(18),
                    border: Border.all(
                      color: isDark ? AppColors.darkBorder : AppColors.lightBorder,
                    ),
                  ),
                  child: Text(
                    q.questionText,
                    style: TextStyle(
                      fontSize: 15.5,
                      fontWeight: FontWeight.w600,
                      height: 1.45,
                      color: isDark ? Colors.white : AppColors.lightTextPrimary,
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                ...List.generate(q.options.length, (idx) {
                  final isSelected = selected == idx;
                  final letter = String.fromCharCode(65 + idx);
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: InkWell(
                      onTap: () {
                        setState(() {
                          _selectedAnswers[q.questionId] = idx;
                        });
                      },
                      borderRadius: BorderRadius.circular(14),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 160),
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          color: isSelected
                              ? AppColors.primary.withValues(alpha: isDark ? 0.22 : 0.1)
                              : (isDark ? AppColors.darkCard : Colors.white),
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: isSelected
                                ? AppColors.primary
                                : (isDark ? AppColors.darkBorder : AppColors.lightBorder),
                            width: isSelected ? 1.8 : 1,
                          ),
                        ),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              width: 26,
                              height: 26,
                              alignment: Alignment.center,
                              decoration: BoxDecoration(
                                color: isSelected
                                    ? AppColors.primary
                                    : (isDark ? Colors.white10 : Colors.grey.shade100),
                                shape: BoxShape.circle,
                              ),
                              child: Text(
                                letter,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                  color: isSelected
                                      ? Colors.white
                                      : (isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary),
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Padding(
                                padding: const EdgeInsets.only(top: 3),
                                child: Text(
                                  q.options[idx],
                                  style: TextStyle(
                                    fontSize: 14,
                                    height: 1.4,
                                    fontWeight: isSelected ? FontWeight.w600 : FontWeight.w500,
                                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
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
        ),

        // Bottom navigation bar
        SafeArea(
          top: false,
          child: Container(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
            decoration: BoxDecoration(
              color: isDark ? AppColors.darkSurface : Colors.white,
              border: Border(
                top: BorderSide(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
              ),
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
                if (_currentIndex < questions.length - 1)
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
                    onPressed: _submitting ? null : _submitPractice,
                    icon: _submitting
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                          )
                        : const Icon(LucideIcons.checkCircle2, size: 16),
                    label: Text(_submitting ? 'Đang chấm...' : 'Nộp bài ($answeredCount/${questions.length})'),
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
        ),
      ],
    );
  }

  Widget _buildResultView(bool isDark, AdaptivePracticeResult res) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        // Score header card
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(
            gradient: AppColors.primaryGradient,
            borderRadius: BorderRadius.circular(20),
          ),
          child: Column(
            children: [
              const Icon(LucideIcons.trophy, color: Colors.white, size: 36),
              const SizedBox(height: 8),
              Text(
                '${res.scorePercent.round()}%',
                style: const TextStyle(
                  fontSize: 34,
                  fontWeight: FontWeight.w900,
                  color: Colors.white,
                ),
              ),
              Text(
                'Đúng ${res.correctCount} / ${res.totalQuestions} câu hỏi',
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                  color: Colors.white70,
                ),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: _loadPractice,
                      icon: const Icon(LucideIcons.refreshCw, size: 15),
                      label: const Text('Luyện bài mới'),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: Colors.white,
                        foregroundColor: AppColors.primaryDark,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: () => Navigator.of(context).pop(true),
                      icon: const Icon(LucideIcons.barChart2, size: 15),
                      label: const Text('Về phân tích'),
                      style: OutlinedButton.styleFrom(
                        foregroundColor: Colors.white,
                        side: const BorderSide(color: Colors.white70),
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),

        // Mastery changes
        if (res.changes.isNotEmpty) ...[
          const SizedBox(height: 18),
          Text(
            'Biến động điểm thành thạo',
            style: TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w800,
              color: isDark ? Colors.white : AppColors.lightTextPrimary,
            ),
          ),
          const SizedBox(height: 10),
          ...res.changes.map((c) {
            final positive = c.delta >= 0;
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
              decoration: BoxDecoration(
                color: isDark ? AppColors.darkCard : Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      c.name,
                      style: TextStyle(
                        fontSize: 13.5,
                        fontWeight: FontWeight.w700,
                        color: isDark ? Colors.white : AppColors.lightTextPrimary,
                      ),
                    ),
                  ),
                  Text(
                    '${c.scoreBefore.round()} → ${c.scoreAfter.round()}',
                    style: TextStyle(
                      fontSize: 12.5,
                      color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                    ),
                  ),
                  const SizedBox(width: 8),
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: (positive ? AppColors.success : AppColors.error).withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '${positive ? '+' : ''}${c.delta.toStringAsFixed(1)}',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w800,
                        color: positive ? AppColors.success : AppColors.error,
                      ),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],

        // Detailed answers review
        const SizedBox(height: 18),
        Text(
          'Chi tiết từng câu',
          style: TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w800,
            color: isDark ? Colors.white : AppColors.lightTextPrimary,
          ),
        ),
        const SizedBox(height: 10),
        ...List.generate(res.results.length, (index) {
          final item = res.results[index];
          return Container(
            margin: const EdgeInsets.only(bottom: 12),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: isDark ? AppColors.darkCard : Colors.white,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(
                color: (item.isCorrect ? AppColors.success : AppColors.error).withValues(alpha: 0.4),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Icon(
                      item.isCorrect ? LucideIcons.checkCircle2 : LucideIcons.xCircle,
                      size: 18,
                      color: item.isCorrect ? AppColors.success : AppColors.error,
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        'Câu ${index + 1}${item.topicName != null ? ' • ${item.topicName}' : ''}',
                        style: TextStyle(
                          fontSize: 12.5,
                          fontWeight: FontWeight.w700,
                          color: item.isCorrect ? AppColors.success : AppColors.error,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Text(
                  item.questionText,
                  style: TextStyle(
                    fontSize: 13.5,
                    fontWeight: FontWeight.w600,
                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
                  ),
                ),
                const SizedBox(height: 8),
                if (item.selectedIndex != null &&
                    item.selectedIndex! >= 0 &&
                    item.selectedIndex! < item.options.length &&
                    !item.isCorrect)
                  Text(
                    'Bạn chọn: ${item.options[item.selectedIndex!]}',
                    style: const TextStyle(fontSize: 12.5, color: AppColors.error),
                  ),
                if (item.correctIndex >= 0 && item.correctIndex < item.options.length)
                  Text(
                    'Đáp án đúng: ${item.options[item.correctIndex]}',
                    style: const TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: AppColors.success,
                    ),
                  ),
                if (item.explanation != null && item.explanation!.trim().isNotEmpty) ...[
                  const SizedBox(height: 6),
                  Text(
                    item.explanation!,
                    style: TextStyle(
                      fontSize: 12,
                      height: 1.4,
                      color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                    ),
                  ),
                ],
              ],
            ),
          );
        }),
      ],
    );
  }
}
