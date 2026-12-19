import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../data/models/adaptive_models.dart';

class AdaptiveProgressChart extends StatelessWidget {
  final List<AdaptiveHistoryPoint> history;
  final bool isRefreshing;

  const AdaptiveProgressChart({
    super.key,
    required this.history,
    this.isRefreshing = false,
  });

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    if (history.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 20),
        child: Center(
          child: Text(
            'Chưa có lịch sử luyện tập cho chủ đề này.',
            style: TextStyle(
              fontSize: 13,
              color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
            ),
          ),
        ),
      );
    }

    final latest = history.last;
    final first = history.first;

    return AnimatedOpacity(
      duration: const Duration(milliseconds: 200),
      opacity: isRefreshing ? 0.55 : 1.0,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            height: 170,
            width: double.infinity,
            child: CustomPaint(
              painter: _ProgressChartPainter(
                history: history,
                isDark: isDark,
              ),
            ),
          ),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Lần đầu: ${first.scoreAfter.round()}%',
                style: TextStyle(
                  fontSize: 11.5,
                  color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                ),
              ),
              Text(
                'Gần nhất: ${latest.scoreAfter.round()}% (${latest.delta >= 0 ? '+' : ''}${latest.delta.toStringAsFixed(1)}%)',
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: latest.delta >= 0 ? AppColors.success : AppColors.error,
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ProgressChartPainter extends CustomPainter {
  final List<AdaptiveHistoryPoint> history;
  final bool isDark;

  _ProgressChartPainter({
    required this.history,
    required this.isDark,
  });

  @override
  void paint(Canvas canvas, Size size) {
    const leftPad = 32.0;
    const rightPad = 14.0;
    const topPad = 14.0;
    const bottomPad = 24.0;

    final chartW = (size.width - leftPad - rightPad).clamp(1.0, double.infinity);
    final chartH = (size.height - topPad - bottomPad).clamp(1.0, double.infinity);

    double yForScore(double score) {
      final clamped = score.clamp(0.0, 100.0);
      return topPad + chartH * (1 - clamped / 100.0);
    }

    double xForIndex(int idx) {
      if (history.length <= 1) return leftPad + chartW / 2;
      return leftPad + (chartW * idx / (history.length - 1));
    }

    final gridPaint = Paint()
      ..color = isDark ? Colors.white12 : Colors.black12
      ..strokeWidth = 1;

    final textStyle = TextStyle(
      color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
      fontSize: 10,
      fontWeight: FontWeight.w600,
    );

    // Horizontal grid lines at 0, 60 (threshold), 80 (mastered), 100
    for (final val in [0, 60, 80, 100]) {
      final y = yForScore(val.toDouble());
      final paint = Paint()
        ..color = val == 80
            ? AppColors.success.withValues(alpha: 0.35)
            : val == 60
                ? AppColors.warning.withValues(alpha: 0.35)
                : gridPaint.color
        ..strokeWidth = 1;

      if (val == 60 || val == 80) {
        // Dashed threshold line
        const dashW = 5.0;
        const gapW = 4.0;
        double startX = leftPad;
        while (startX < leftPad + chartW) {
          final endX = (startX + dashW).clamp(leftPad, leftPad + chartW);
          canvas.drawLine(Offset(startX, y), Offset(endX, y), paint);
          startX += dashW + gapW;
        }
      } else {
        canvas.drawLine(Offset(leftPad, y), Offset(leftPad + chartW, y), paint);
      }

      final tp = TextPainter(
        text: TextSpan(text: '$val', style: textStyle),
        textDirection: TextDirection.ltr,
      )..layout();
      tp.paint(canvas, Offset(leftPad - tp.width - 6, y - tp.height / 2));
    }

    final points = <Offset>[];
    for (int i = 0; i < history.length; i++) {
      points.add(Offset(xForIndex(i), yForScore(history[i].scoreAfter)));
    }

    // Area fill under the line
    if (points.length >= 2) {
      final areaPath = Path()..moveTo(points.first.dx, topPad + chartH);
      for (final p in points) {
        areaPath.lineTo(p.dx, p.dy);
      }
      areaPath.lineTo(points.last.dx, topPad + chartH);
      areaPath.close();

      final areaPaint = Paint()
        ..shader = LinearGradient(
          begin: Alignment.topCenter,
          end: Alignment.bottomCenter,
          colors: [
            AppColors.primary.withValues(alpha: isDark ? 0.32 : 0.22),
            AppColors.primary.withValues(alpha: 0.0),
          ],
        ).createShader(Rect.fromLTWH(leftPad, topPad, chartW, chartH));
      canvas.drawPath(areaPath, areaPaint);

      // Line
      final linePath = Path()..moveTo(points.first.dx, points.first.dy);
      for (int i = 1; i < points.length; i++) {
        linePath.lineTo(points[i].dx, points[i].dy);
      }
      final linePaint = Paint()
        ..color = isDark ? AppColors.primaryLight : AppColors.primary
        ..strokeWidth = 2.5
        ..style = PaintingStyle.stroke
        ..strokeCap = StrokeCap.round
        ..strokeJoin = StrokeJoin.round;
      canvas.drawPath(linePath, linePaint);
    }

    // Data point dots
    final dotFill = Paint()..color = isDark ? AppColors.primaryLight : AppColors.primary;
    final dotStroke = Paint()
      ..color = isDark ? AppColors.darkCard : Colors.white
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke;

    for (int i = 0; i < points.length; i++) {
      final p = points[i];
      canvas.drawCircle(p, 4.2, dotFill);
      canvas.drawCircle(p, 4.2, dotStroke);

      // Show attempt labels on first, last, and sparsely in between
      final showLabel = i == 0 ||
          i == points.length - 1 ||
          (points.length <= 6) ||
          (i % ((points.length / 4).ceil()) == 0);
      if (showLabel) {
        final tp = TextPainter(
          text: TextSpan(text: '#${history[i].attempt}', style: textStyle),
          textDirection: TextDirection.ltr,
        )..layout();
        tp.paint(canvas, Offset(p.dx - tp.width / 2, topPad + chartH + 6));
      }
    }
  }

  @override
  bool shouldRepaint(covariant _ProgressChartPainter oldDelegate) {
    return oldDelegate.history != history || oldDelegate.isDark != isDark;
  }
}
