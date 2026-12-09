import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../data/offline_dependencies.dart';
import '../screens/offline_library_screen.dart';

typedef OfflineEntryResolver = Future<String?> Function();

class OfflineEntryButton extends StatefulWidget {
  final OfflineEntryResolver? resolver;

  const OfflineEntryButton({super.key, this.resolver});

  static Future<String?> defaultResolver() async {
    final userId = await OfflineDependencies.savedUserId();
    if (userId == null) return null;
    return await OfflineDependencies.hasSavedContent(userId) ? userId : null;
  }

  @override
  State<OfflineEntryButton> createState() => _OfflineEntryButtonState();
}

class _OfflineEntryButtonState extends State<OfflineEntryButton> {
  String? _userId;

  @override
  void initState() {
    super.initState();
    _resolve();
  }

  Future<void> _resolve() async {
    String? userId;
    try {
      userId = await (widget.resolver ?? OfflineEntryButton.defaultResolver)();
    } catch (_) {
      userId = null;
    }
    if (mounted && userId != null) setState(() => _userId = userId);
  }

  @override
  Widget build(BuildContext context) {
    final userId = _userId;
    if (userId == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsets.only(top: AppSpacing.md),
      child: CustomButton(
        text: 'Vào kho học offline',
        icon: const Icon(LucideIcons.cloudOff, size: 16),
        variant: ButtonVariant.outline,
        isFullWidth: true,
        onPressed: () => Navigator.of(context).push(
          MaterialPageRoute(builder: (_) => OfflineLibraryScreen(userId: userId)),
        ),
      ),
    );
  }
}
