import 'package:flutter/material.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';

const List<String> answerLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

String answerLetter(int index) => index < answerLetters.length ? answerLetters[index] : '${index + 1}';

class AnswerOptionTile extends StatelessWidget {
  final String letter;
  final String text;
  final bool isSelected;
  final VoidCallback? onTap;
  final Color? highlight;

  const AnswerOptionTile({super.key, required this.letter, required this.text, required this.isSelected, this.onTap, this.highlight});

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
