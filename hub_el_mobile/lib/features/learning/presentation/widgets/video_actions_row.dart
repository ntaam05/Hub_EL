import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../domain/entities/video_item_entity.dart';

class VideoActionsRow extends StatefulWidget {
  final VideoItemEntity video;
  final VoidCallback? onLikeToggle;
  final VoidCallback? onShareTap;
  final VoidCallback? onReportTap;
  final Future<String?> Function(String reason)? onReportSubmit;
  final bool isLiked;
  final bool isReported;

  const VideoActionsRow({
    super.key,
    required this.video,
    this.onLikeToggle,
    this.onShareTap,
    this.onReportTap,
    this.onReportSubmit,
    this.isLiked = false,
    this.isReported = false,
  });

  @override
  State<VideoActionsRow> createState() => _VideoActionsRowState();
}

class _VideoActionsRowState extends State<VideoActionsRow> {
  late bool _liked;

  @override
  void initState() {
    super.initState();
    _liked = widget.isLiked;
  }

  @override
  void didUpdateWidget(covariant VideoActionsRow oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.isLiked != widget.isLiked) {
      _liked = widget.isLiked;
    }
  }

  void _showReportDialog(BuildContext context) {
    if (widget.isReported) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Bạn đã báo cáo video này rồi và báo cáo đang chờ xem xét.'),
          backgroundColor: Colors.orange,
        ),
      );
      return;
    }

    widget.onReportTap?.call();

    showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (_) => _ReportVideoDialog(
        onReportSubmit: widget.onReportSubmit,
      ),
    ).then((submitted) {
      if (submitted == true && context.mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Cảm ơn bạn! Báo cáo đã được gửi đến Ban Quản Trị xem xét. Nếu video bị cấm, bạn sẽ nhận +5 xu!',
            ),
            backgroundColor: Colors.orange,
            duration: Duration(seconds: 4),
          ),
        );
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Hàng nút hành động: Like, Report, Share
        Row(
          children: [
            // Nút Like (Thả tim)
            InkWell(
              onTap: () {
                setState(() => _liked = !_liked);
                widget.onLikeToggle?.call();
              },
              borderRadius: BorderRadius.circular(999),
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: _liked
                      ? Colors.red.withValues(alpha: 0.15)
                      : (isDark ? AppColors.darkCard : Colors.grey.shade100),
                  border: Border.all(
                    color: _liked
                        ? Colors.red.withValues(alpha: 0.4)
                        : (isDark ? AppColors.darkBorder : Colors.grey.shade300),
                  ),
                ),
                child: Icon(
                  LucideIcons.heart,
                  size: 20,
                  color: _liked ? Colors.red : (isDark ? Colors.grey.shade400 : Colors.grey.shade600),
                ),
              ),
            ),
            AppSpacing.gapH8,

            // Nút Báo Cáo (Flag)
            InkWell(
              onTap: () => _showReportDialog(context),
              borderRadius: BorderRadius.circular(999),
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: widget.isReported
                      ? Colors.orange.withValues(alpha: 0.15)
                      : (isDark ? AppColors.darkCard : Colors.grey.shade100),
                  border: Border.all(
                    color: widget.isReported
                        ? Colors.orange.withValues(alpha: 0.4)
                        : (isDark ? AppColors.darkBorder : Colors.grey.shade300),
                  ),
                ),
                child: Icon(
                  LucideIcons.flag,
                  size: 20,
                  color: widget.isReported
                      ? Colors.orange
                      : (isDark ? Colors.grey.shade400 : Colors.grey.shade600),
                ),
              ),
            ),
            AppSpacing.gapH8,

            // Nút Chia Sẻ (Share2)
            InkWell(
              onTap: () {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text('Đã sao chép link video: ${widget.video.youtubeUrl}'),
                    backgroundColor: AppColors.primary,
                  ),
                );
              },
              borderRadius: BorderRadius.circular(999),
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: isDark ? AppColors.darkCard : Colors.grey.shade100,
                  border: Border.all(
                    color: isDark ? AppColors.darkBorder : Colors.grey.shade300,
                  ),
                ),
                child: Icon(
                  LucideIcons.share2,
                  size: 20,
                  color: isDark ? Colors.grey.shade400 : Colors.grey.shade600,
                ),
              ),
            ),
          ],
        ),
        AppSpacing.gapV16,

        // Tiêu đề video bài học
        Text(
          widget.video.title,
          maxLines: 2,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w900,
            height: 1.3,
            color: isDark ? Colors.white : AppColors.lightTextPrimary,
          ),
        ),
        AppSpacing.gapV6,

        // Kênh YouTube
        Row(
          children: [
            Icon(
              LucideIcons.userCircle,
              size: 16,
              color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
            ),
            AppSpacing.gapH6,
            Text(
              widget.video.channelTitle,
              style: TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
              ),
            ),
          ],
        ),
      ],
    );
  }
}

class _ReportVideoDialog extends StatefulWidget {
  final Future<String?> Function(String reason)? onReportSubmit;

  const _ReportVideoDialog({this.onReportSubmit});

  @override
  State<_ReportVideoDialog> createState() => _ReportVideoDialogState();
}

class _ReportVideoDialogState extends State<_ReportVideoDialog> {
  static const List<String> _predefinedReasons = [
    'Chứa nội dung giải trí, chơi game',
    'Sai kiến thức, thông tin lệch lạc',
    'Nội dung phản cảm, độc hại',
  ];

  final TextEditingController _detailController = TextEditingController();
  String? _selectedReason;
  bool _isSubmitting = false;
  String? _errorText;

  @override
  void dispose() {
    _detailController.dispose();
    super.dispose();
  }

  String _buildFinalReason() {
    final detail = _detailController.text.trim();
    if (_selectedReason != null && detail.isNotEmpty) {
      return '$_selectedReason — $detail';
    }
    return _selectedReason ?? detail;
  }

  Future<void> _handleSubmit() async {
    final detail = _detailController.text.trim();
    if (detail.length > 400) {
      setState(() {
        _errorText = 'Mô tả chi tiết không được vượt quá 400 ký tự.';
      });
      return;
    }

    final reason = _buildFinalReason();
    if (reason.isEmpty) return;

    setState(() {
      _isSubmitting = true;
      _errorText = null;
    });

    String? submitError;
    if (widget.onReportSubmit != null) {
      submitError = await widget.onReportSubmit!(reason);
    }

    if (!mounted) return;

    if (submitError == null) {
      Navigator.of(context).pop(true);
    } else {
      setState(() {
        _isSubmitting = false;
        _errorText = submitError;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return AlertDialog(
      backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      title: const Row(
        children: [
          Icon(LucideIcons.alertTriangle, color: Colors.orange, size: 22),
          SizedBox(width: 8),
          Text('Báo cáo Video', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
        ],
      ),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Giúp cộng đồng loại bỏ các video giải trí rác hoặc sai lệch kiến thức khỏi hệ thống.',
              style: TextStyle(fontSize: 12, color: Colors.grey),
            ),
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
              decoration: BoxDecoration(
                color: Colors.amber.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: Colors.amber.withValues(alpha: 0.35)),
              ),
              child: Row(
                children: [
                  const Icon(LucideIcons.coins, color: Colors.amber, size: 16),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Nếu Admin xác nhận video lỗi và cấm, bạn sẽ nhận được +5 xu!',
                      style: TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                        color: isDark ? Colors.amber.shade300 : Colors.amber.shade900,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            AppSpacing.gapV12,
            ..._predefinedReasons.map(
              (reason) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: InkWell(
                  onTap: _isSubmitting
                      ? null
                      : () => setState(() {
                            _selectedReason = _selectedReason == reason ? null : reason;
                            _errorText = null;
                          }),
                  borderRadius: BorderRadius.circular(10),
                  child: Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                    decoration: BoxDecoration(
                      color: _selectedReason == reason
                          ? Colors.orange.withValues(alpha: 0.15)
                          : (isDark ? Colors.white.withValues(alpha: 0.05) : Colors.grey.shade100),
                      borderRadius: BorderRadius.circular(10),
                      border: Border.all(
                        color: _selectedReason == reason
                            ? Colors.orange
                            : (isDark ? Colors.white12 : Colors.grey.shade300),
                      ),
                    ),
                    child: Text(
                      reason,
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: _selectedReason == reason ? Colors.orange : null,
                      ),
                    ),
                  ),
                ),
              ),
            ),
            AppSpacing.gapV4,
            TextField(
              controller: _detailController,
              enabled: !_isSubmitting,
              maxLines: 3,
              style: const TextStyle(fontSize: 12.5),
              decoration: InputDecoration(
                hintText: 'Mô tả chi tiết lỗi (VD: phút 3:20 giải sai, video không liên quan bài học...)',
                hintStyle: TextStyle(
                  fontSize: 12,
                  color: isDark ? Colors.grey.shade500 : Colors.grey.shade600,
                ),
                filled: true,
                fillColor: isDark ? Colors.white.withValues(alpha: 0.05) : Colors.grey.shade100,
                contentPadding: const EdgeInsets.all(12),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(
                    color: isDark ? Colors.white12 : Colors.grey.shade300,
                  ),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: BorderSide(
                    color: isDark ? Colors.white12 : Colors.grey.shade300,
                  ),
                ),
                focusedBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: Colors.orange),
                ),
              ),
            ),
            AppSpacing.gapV4,
            ValueListenableBuilder<TextEditingValue>(
              valueListenable: _detailController,
              builder: (context, textValue, _) {
                final len = textValue.text.length;
                return Align(
                  alignment: Alignment.centerRight,
                  child: Text(
                    '$len/400',
                    style: TextStyle(
                      fontSize: 11,
                      color: len > 400 ? Colors.redAccent : Colors.grey,
                    ),
                  ),
                );
              },
            ),
            if (_errorText != null) ...[
              AppSpacing.gapV6,
              Text(
                _errorText!,
                style: const TextStyle(fontSize: 12, color: Colors.redAccent),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _isSubmitting ? null : () => Navigator.of(context).pop(false),
          child: const Text('Hủy'),
        ),
        ValueListenableBuilder<TextEditingValue>(
          valueListenable: _detailController,
          builder: (context, textValue, _) {
            final hasInput = _selectedReason != null || textValue.text.trim().isNotEmpty;
            return ElevatedButton(
              style: ElevatedButton.styleFrom(
                backgroundColor: Colors.orange,
                foregroundColor: Colors.white,
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
              ),
              onPressed: (!hasInput || _isSubmitting) ? null : _handleSubmit,
              child: _isSubmitting
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white),
                    )
                  : const Text('Gửi Báo Cáo'),
            );
          },
        ),
      ],
    );
  }
}

