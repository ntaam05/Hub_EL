import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../domain/entities/adaptive_entities.dart';
import 'mastery_style.dart';

class MasteryChart extends StatelessWidget {
  final List<HistoryPoint> points;
  final double height;

  const MasteryChart({super.key, required this.points, this.height = 200});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final count = points.isEmpty ? 0 : points.length + 1;
    return Semantics(
      label: 'Biểu đồ điểm thành thạo qua $count mốc',
      child: SizedBox(
        height: height,
        width: double.infinity,
        child: CustomPaint(
          painter: MasteryChartPainter(
            points: points,
            lineColor: AppColors.primary,
            gridColor: isDark ? AppColors.darkBorder : AppColors.lightBorder,
            labelColor: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
            surfaceColor: isDark ? AppColors.darkCard : AppColors.lightCard,
          ),
        ),
      ),
    );
  }
}

class MasteryChartPainter extends CustomPainter {
  static const double leftPad = 30;
  static const double rightPad = 10;
  static const double topPad = 10;
  static const double bottomPad = 22;
  static const List<double> thresholds = [60, 80];

  final List<HistoryPoint> points;
  final Color lineColor;
  final Color gridColor;
  final Color labelColor;
  final Color surfaceColor;

  MasteryChartPainter({
    required this.points,
    required this.lineColor,
    required this.gridColor,
    required this.labelColor,
    required this.surfaceColor,
  });

  List<double> get values {
    if (points.isEmpty) return const [];
    return [points.first.scoreBefore, ...points.map((p) => p.scoreAfter)];
  }

  List<MasteryStatus?> get statuses {
    if (points.isEmpty) return const [];
    return [null, ...points.map((p) => p.status)];
  }

  static Offset pointAt(int index, int count, double value, Size size) {
    final chartWidth = size.width - leftPad - rightPad;
    final chartHeight = size.height - topPad - bottomPad;
    final x = count <= 1 ? leftPad + chartWidth / 2 : leftPad + chartWidth * index / (count - 1);
    final y = topPad + chartHeight * (1 - value.clamp(0, 100) / 100);
    return Offset(x, y);
  }

  @override
  void paint(Canvas canvas, Size size) {
    if (size.width <= leftPad + rightPad || size.height <= topPad + bottomPad) return;

    final grid = Paint()
      ..color = gridColor
      ..strokeWidth = 1;
    for (final level in [0.0, 25.0, 50.0, 75.0, 100.0]) {
      final y = pointAt(0, 1, level, size).dy;
      canvas.drawLine(Offset(leftPad, y), Offset(size.width - rightPad, y), grid);
      _drawText(canvas, level.toStringAsFixed(0), Offset(0, y - 6), labelColor, 10, width: leftPad - 6, align: TextAlign.right);
    }

    for (final threshold in thresholds) {
      final y = pointAt(0, 1, threshold, size).dy;
      final color = MasteryStyle.of(threshold >= 80 ? MasteryStatus.mastered : MasteryStatus.weak).color.withValues(alpha: 0.55);
      _drawDashed(canvas, Offset(leftPad, y), Offset(size.width - rightPad, y), color);
    }

    final data = values;
    if (data.isEmpty) return;
    final count = data.length;
    final offsets = [for (var i = 0; i < count; i++) pointAt(i, count, data[i], size)];

    if (count > 1) {
      final area = Path()..moveTo(offsets.first.dx, size.height - bottomPad);
      for (final o in offsets) {
        area.lineTo(o.dx, o.dy);
      }
      area
        ..lineTo(offsets.last.dx, size.height - bottomPad)
        ..close();
      canvas.drawPath(
        area,
        Paint()
          ..shader = LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [lineColor.withValues(alpha: 0.22), lineColor.withValues(alpha: 0.0)],
          ).createShader(Rect.fromLTWH(0, topPad, size.width, size.height - topPad - bottomPad)),
      );

      final line = Path()..moveTo(offsets.first.dx, offsets.first.dy);
      for (final o in offsets.skip(1)) {
        line.lineTo(o.dx, o.dy);
      }
      canvas.drawPath(
        line,
        Paint()
          ..color = lineColor
          ..strokeWidth = 2.5
          ..style = PaintingStyle.stroke
          ..strokeJoin = StrokeJoin.round
          ..strokeCap = StrokeCap.round,
      );
    }

    final labelEvery = math.max(1, (count / 6).ceil());
    final pointStatuses = statuses;
    for (var i = 0; i < count; i++) {
      final status = pointStatuses[i];
      final color = status == null ? labelColor : MasteryStyle.of(status).color;
      canvas.drawCircle(offsets[i], 5, Paint()..color = surfaceColor);
      canvas.drawCircle(offsets[i], 4, Paint()..color = color);
      if (i % labelEvery == 0 || i == count - 1) {
        final label = i == 0 ? 'Đầu' : 'L$i';
        _drawText(canvas, label, Offset(offsets[i].dx - 20, size.height - bottomPad + 6), labelColor, 10, width: 40, align: TextAlign.center);
      }
    }
  }

  void _drawDashed(Canvas canvas, Offset start, Offset end, Color color) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1;
    const dash = 4.0;
    const gap = 4.0;
    var x = start.dx;
    while (x < end.dx) {
      canvas.drawLine(Offset(x, start.dy), Offset(math.min(x + dash, end.dx), start.dy), paint);
      x += dash + gap;
    }
  }

  void _drawText(Canvas canvas, String text, Offset offset, Color color, double fontSize,
      {required double width, TextAlign align = TextAlign.left}) {
    final painter = TextPainter(
      text: TextSpan(text: text, style: TextStyle(color: color, fontSize: fontSize, fontWeight: FontWeight.w600)),
      textAlign: align,
      textDirection: TextDirection.ltr,
    )..layout(minWidth: width, maxWidth: width);
    painter.paint(canvas, offset);
  }

  @override
  bool shouldRepaint(covariant MasteryChartPainter oldDelegate) {
    return oldDelegate.points != points ||
        oldDelegate.lineColor != lineColor ||
        oldDelegate.gridColor != gridColor ||
        oldDelegate.labelColor != labelColor;
  }
}
