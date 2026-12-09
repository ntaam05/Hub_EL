import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../../../shared/widgets/custom_button.dart';
import '../../../../shared/widgets/custom_dialog.dart';
import '../../../../shared/widgets/empty_state_widget.dart';
import '../../../../shared/widgets/loading_widget.dart';
import '../../../adaptive/presentation/widgets/adaptive_section.dart';
import '../../data/offline_dependencies.dart';
import '../../data/repositories/offline_repository.dart';
import '../../domain/entities/offline_entities.dart';
import '../cubit/offline_library_cubit.dart';
import '../widgets/offline_widgets.dart';
import 'offline_pack_screen.dart';
import 'offline_vocabulary_screen.dart';
import 'offline_wiki_screen.dart';

class OfflineLibraryScreen extends StatefulWidget {
  final String? userId;
  final OfflineRepository? repository;

  const OfflineLibraryScreen({super.key, this.userId, this.repository});

  @override
  State<OfflineLibraryScreen> createState() => _OfflineLibraryScreenState();
}

class _OfflineLibraryScreenState extends State<OfflineLibraryScreen> {
  late final Future<OfflineRepository?> _repository;

  @override
  void initState() {
    super.initState();
    _repository = widget.repository != null
        ? Future.value(widget.repository)
        : OfflineDependencies.open(context, userId: widget.userId);
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return FutureBuilder<OfflineRepository?>(
      future: _repository,
      builder: (context, snapshot) {
        if (snapshot.connectionState != ConnectionState.done) {
          return Scaffold(
            backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
            appBar: _appBar(isDark),
            body: const LoadingWidget(message: 'Đang mở kho học offline...'),
          );
        }
        final repository = snapshot.data;
        if (repository == null) {
          return Scaffold(
            backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
            appBar: _appBar(isDark),
            body: const EmptyStateWidget(
              icon: LucideIcons.cloudOff,
              title: 'Chưa có phiên đăng nhập',
              description: 'Hãy đăng nhập khi có mạng để tải nội dung về máy.',
            ),
          );
        }
        return BlocProvider(
          create: (_) => OfflineLibraryCubit(repository: repository)..load(),
          child: const _LibraryView(),
        );
      },
    );
  }

  AppBar _appBar(bool isDark) => AppBar(
        title: const Text('HỌC OFFLINE', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0.5,
      );
}

class _LibraryView extends StatelessWidget {
  const _LibraryView();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return BlocConsumer<OfflineLibraryCubit, OfflineLibraryState>(
      listenWhen: (prev, curr) => curr.notice != null && prev.notice != curr.notice,
      listener: (context, state) {
        final notice = state.notice!;
        ScaffoldMessenger.of(context)
          ..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(
            content: Text(notice.message),
            backgroundColor: notice.isError ? AppColors.error : AppColors.success,
          ));
      },
      builder: (context, state) {
        final cubit = context.read<OfflineLibraryCubit>();
        return Scaffold(
          backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
          appBar: AppBar(
            title: const Text('HỌC OFFLINE', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 15)),
            backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
            elevation: 0.5,
            actions: [
              IconButton(
                tooltip: 'Kiểm tra kết nối',
                icon: const Icon(LucideIcons.rotateCw, size: 19),
                onPressed: state.network == NetworkState.checking ? null : cubit.checkConnection,
              ),
            ],
          ),
          body: state.isLoading
              ? const LoadingWidget(message: 'Đang đọc dữ liệu trên máy...')
              : RefreshIndicator(
                  onRefresh: cubit.checkConnection,
                  child: ListView(
                    padding: AppSpacing.paddingMd,
                    physics: const AlwaysScrollableScrollPhysics(),
                    children: [
                      _StatusBanners(state: state),
                      _PackSection(state: state),
                      AppSpacing.gapV12,
                      _VocabularySection(state: state),
                      AppSpacing.gapV12,
                      _WikiSection(state: state),
                      AppSpacing.gapV12,
                      _StorageFooter(state: state),
                      AppSpacing.gapV24,
                    ],
                  ),
                ),
        );
      },
    );
  }
}

class _StatusBanners extends StatelessWidget {
  final OfflineLibraryState state;

  const _StatusBanners({required this.state});

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<OfflineLibraryCubit>();
    final banners = <Widget>[
      if (state.network == NetworkState.offline)
        const OfflineBanner(
          icon: LucideIcons.wifiOff,
          color: AppColors.warning,
          title: 'Bạn đang offline',
          message: 'Bạn vẫn học được nội dung đã tải. Kết quả sẽ được gửi khi có mạng.',
        ),
      if (state.pendingCount > 0)
        OfflineBanner(
          icon: LucideIcons.cloudUpload,
          color: AppColors.info,
          title: '${state.pendingCount} bài chờ đồng bộ',
          message: 'Điểm thành thạo sẽ cập nhật sau khi máy chủ nhận bài.',
          actionText: 'Đồng bộ',
          isLoading: state.isSyncing,
          onAction: state.isSyncing ? null : () => cubit.syncNow(),
        ),
    ];
    if (banners.isEmpty) return const SizedBox.shrink();
    return Column(
      children: [
        for (final banner in banners) ...[banner, AppSpacing.gapV12],
      ],
    );
  }
}

class _PackSection extends StatelessWidget {
  final OfflineLibraryState state;

  const _PackSection({required this.state});

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<OfflineLibraryCubit>();
    final canDownload = state.isOnline && (state.manifest?.practiceAvailable ?? true);
    return AdaptiveSection(
      icon: LucideIcons.dumbbell,
      color: AppColors.primary,
      title: 'Gói luyện tập',
      subtitle: 'Câu hỏi theo chủ đề bạn còn yếu, làm được khi không có mạng.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (state.packs.isEmpty)
            const AdaptiveHint('Chưa có gói nào trên máy.')
          else
            for (final saved in state.packs) _PackTile(saved: saved, busy: state.isBusy('pack:${saved.pack.packId}')),
          AppSpacing.gapV8,
          CustomButton(
            text: 'Tải gói mới',
            icon: const Icon(LucideIcons.download, size: 16),
            variant: ButtonVariant.outline,
            size: ButtonSize.small,
            isFullWidth: true,
            isLoading: state.isBusy('pack'),
            onPressed: canDownload ? cubit.downloadPracticePack : null,
          ),
          if (!state.isOnline)
            const AdaptiveHint('Cần có mạng để tải gói mới.')
          else if (state.manifest?.practiceAvailable == false)
            const AdaptiveHint('Bạn chưa có chủ đề cần luyện. Hãy làm thêm quiz sau video để hệ thống đánh giá.'),
        ],
      ),
    );
  }
}

class _PackTile extends StatelessWidget {
  final SavedPack saved;
  final bool busy;

  const _PackTile({required this.saved, required this.busy});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cubit = context.read<OfflineLibraryCubit>();
    final now = cubit.repository.clock();
    final style = PackStatusStyle.of(saved, now);
    final topics = saved.pack.topics.map((t) => t.name).join(', ');
    final attempt = saved.attempt;
    final detail = attempt != null
        ? 'Đúng ${attempt.correctCount}/${attempt.totalQuestions} · ${formatDay(attempt.completedAt)}'
        : '${saved.pack.questions.length} câu · ${formatExpiry(saved.pack.expiresAt, now)}';

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        borderRadius: AppRadius.borderLg,
        onTap: () async {
          await Navigator.of(context).push(MaterialPageRoute(
            builder: (_) => OfflinePackScreen(repository: cubit.repository, packId: saved.pack.packId),
          ));
          await cubit.refreshLocal();
        },
        child: Container(
          padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
          decoration: BoxDecoration(
            color: isDark ? AppColors.darkInputFill : AppColors.lightInputFill,
            borderRadius: AppRadius.borderLg,
          ),
          child: Row(
            children: [
              Icon(style.icon, size: 20, color: style.color),
              AppSpacing.gapH12,
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      topics.isEmpty ? 'Gói luyện tập' : topics,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                      ),
                    ),
                    AppSpacing.gapV4,
                    Wrap(
                      spacing: 8,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        OfflineStatusChip(label: style.label, color: style.color),
                        Text(detail,
                            style: TextStyle(fontSize: 12, color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted)),
                      ],
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Xoá gói',
                icon: const Icon(LucideIcons.trash2, size: 18),
                color: isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
                onPressed: busy ? null : () => _confirmRemove(context, cubit),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> _confirmRemove(BuildContext context, OfflineLibraryCubit cubit) async {
    final pending = saved.attempt != null && saved.syncStatus == PackSyncStatus.pending;
    var confirmed = false;
    await CustomDialog.show(
      context: context,
      title: 'Xoá gói luyện tập?',
      message: pending
          ? 'Bài làm của gói này chưa được đồng bộ. Nếu xoá, kết quả sẽ không được tính.'
          : 'Gói sẽ bị xoá khỏi máy.',
      type: pending ? DialogType.warning : DialogType.info,
      confirmText: 'Xoá',
      cancelText: 'Huỷ',
      isDestructive: true,
      onConfirm: () => confirmed = true,
    );
    if (confirmed) await cubit.removePack(saved.pack.packId);
  }
}

class _VocabularySection extends StatelessWidget {
  final OfflineLibraryState state;

  const _VocabularySection({required this.state});

  @override
  Widget build(BuildContext context) {
    final cubit = context.read<OfflineLibraryCubit>();
    final vocabulary = state.vocabulary;
    final busy = state.isBusy('vocabulary');
    final remoteCount = state.manifest?.vocabularyCount;

    return AdaptiveSection(
      icon: LucideIcons.languages,
      color: AppColors.secondary,
      title: 'Từ vựng',
      subtitle: vocabulary == null
          ? (remoteCount != null ? '$remoteCount từ trong kho của bạn' : 'Ôn lại từ vựng từ các thẻ Wiki đã học.')
          : '${vocabulary.items.length} từ · lưu ngày ${formatDay(vocabulary.savedAt)}',
      trailing: vocabulary == null
          ? null
          : IconButton(
              tooltip: 'Xoá từ vựng',
              icon: const Icon(LucideIcons.trash2, size: 18),
              onPressed: busy ? null : cubit.removeVocabulary,
            ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (vocabulary != null && vocabulary.items.isNotEmpty) ...[
            Row(
              children: [
                Expanded(
                  child: CustomButton(
                    text: 'Thẻ ghi nhớ',
                    icon: const Icon(LucideIcons.layers, size: 16),
                    size: ButtonSize.small,
                    onPressed: () => _open(context, vocabulary, VocabularyMode.flashcards),
                  ),
                ),
                AppSpacing.gapH8,
                Expanded(
                  child: CustomButton(
                    text: 'Trắc nghiệm',
                    icon: const Icon(LucideIcons.listChecks, size: 16),
                    size: ButtonSize.small,
                    variant: ButtonVariant.secondary,
                    onPressed: vocabulary.items.length >= 4 ? () => _open(context, vocabulary, VocabularyMode.quiz) : null,
                  ),
                ),
              ],
            ),
            AppSpacing.gapV8,
          ],
          if (vocabulary != null && vocabulary.items.isEmpty) const AdaptiveHint('Kho từ vựng đang trống.'),
          if (vocabulary == null || state.vocabularyHasUpdate || state.isOnline)
            CustomButton(
              text: vocabulary == null
                  ? 'Tải từ vựng về máy'
                  : (state.vocabularyHasUpdate ? 'Cập nhật từ vựng' : 'Tải lại từ vựng'),
              icon: const Icon(LucideIcons.download, size: 16),
              variant: ButtonVariant.outline,
              size: ButtonSize.small,
              isFullWidth: true,
              isLoading: busy,
              onPressed: state.isOnline && !(vocabulary == null && remoteCount == 0) ? cubit.downloadVocabulary : null,
            ),
          if (!state.isOnline && vocabulary == null)
            const AdaptiveHint('Cần có mạng để tải từ vựng.')
          else if (state.isOnline && vocabulary == null && remoteCount == 0)
            const AdaptiveHint('Kho từ vựng đang trống. Học thẻ Wiki để có thêm từ mới.'),
        ],
      ),
    );
  }

  void _open(BuildContext context, SavedVocabulary vocabulary, VocabularyMode mode) {
    Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => OfflineVocabularyScreen(vocabulary: vocabulary, mode: mode),
    ));
  }
}

class _WikiSection extends StatelessWidget {
  final OfflineLibraryState state;

  const _WikiSection({required this.state});

  @override
  Widget build(BuildContext context) {
    final remote = state.manifest?.wikiCards ?? const <WikiCardMeta>[];
    final remoteIds = remote.map((c) => c.cardId).toSet();
    final savedOnly = state.wikiCards.where((c) => !remoteIds.contains(c.meta.cardId)).map((c) => c.meta);
    final cards = [...remote, ...savedOnly];

    return AdaptiveSection(
      icon: LucideIcons.bookOpen,
      color: AppColors.info,
      title: 'Thẻ Wiki',
      subtitle: '${state.wikiCards.length} thẻ đã lưu trên máy',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (cards.isEmpty)
            AdaptiveHint(state.isOnline
                ? 'Bạn chưa sở hữu thẻ Wiki nào.'
                : 'Chưa có thẻ nào trên máy. Kết nối mạng để xem danh sách thẻ.')
          else
            for (final meta in cards) _WikiTile(meta: meta, state: state),
        ],
      ),
    );
  }
}

class _WikiTile extends StatelessWidget {
  final WikiCardMeta meta;
  final OfflineLibraryState state;

  const _WikiTile({required this.meta, required this.state});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cubit = context.read<OfflineLibraryCubit>();
    final saved = state.savedCard(meta.cardId);
    final busy = state.isBusy('wiki:${meta.cardId}');
    final hasUpdate = state.hasUpdate(meta);
    final muted = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;

    final String statusText;
    final Color statusColor;
    if (saved != null) {
      statusText = hasUpdate ? 'Có bản mới' : 'Đã lưu';
      statusColor = hasUpdate ? AppColors.warning : AppColors.success;
    } else if (!meta.hasLesson) {
      statusText = 'Chưa có bài học';
      statusColor = muted;
    } else {
      statusText = 'Chưa tải';
      statusColor = AppColors.primary;
    }

    Widget action;
    if (busy) {
      action = const Padding(
        padding: EdgeInsets.all(12),
        child: SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)),
      );
    } else if (saved != null) {
      action = Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (hasUpdate && state.isOnline)
            IconButton(
              tooltip: 'Cập nhật',
              icon: const Icon(LucideIcons.refreshCw, size: 18),
              onPressed: () => cubit.downloadWikiCard(meta.cardId),
            ),
          IconButton(
            tooltip: 'Xoá khỏi máy',
            icon: const Icon(LucideIcons.trash2, size: 18),
            color: muted,
            onPressed: () => cubit.removeWikiCard(meta.cardId),
          ),
        ],
      );
    } else {
      action = IconButton(
        tooltip: 'Tải về máy',
        icon: const Icon(LucideIcons.cloudDownload, size: 19),
        color: AppColors.primary,
        onPressed: meta.hasLesson && state.isOnline ? () => cubit.downloadWikiCard(meta.cardId) : null,
      );
    }

    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: InkWell(
        borderRadius: AppRadius.borderLg,
        onTap: saved == null
            ? null
            : () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => OfflineWikiScreen(card: saved))),
        child: Container(
          padding: const EdgeInsets.fromLTRB(12, 8, 4, 8),
          decoration: BoxDecoration(
            color: isDark ? AppColors.darkInputFill : AppColors.lightInputFill,
            borderRadius: AppRadius.borderLg,
          ),
          child: Row(
            children: [
              Container(
                width: 34,
                height: 34,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: AppColors.info.withValues(alpha: 0.12),
                  borderRadius: AppRadius.borderMd,
                ),
                child: Text(
                  meta.rarity,
                  style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w900, color: AppColors.info),
                ),
              ),
              AppSpacing.gapH12,
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      meta.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
                      ),
                    ),
                    AppSpacing.gapV4,
                    OfflineStatusChip(label: statusText, color: statusColor),
                  ],
                ),
              ),
              action,
            ],
          ),
        ),
      ),
    );
  }
}

class _StorageFooter extends StatelessWidget {
  final OfflineLibraryState state;

  const _StorageFooter({required this.state});

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final cubit = context.read<OfflineLibraryCubit>();
    final muted = isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted;
    final hasData = state.packs.isNotEmpty || state.vocabulary != null || state.wikiCards.isNotEmpty || state.pendingCount > 0;
    final canClear = hasData && !state.isBusy('all');
    return Row(
      children: [
        Icon(LucideIcons.hardDrive, size: 16, color: muted),
        AppSpacing.gapH8,
        Expanded(
          child: Text('Đang dùng ${formatBytes(state.storageBytes)} trên máy',
              style: TextStyle(fontSize: 12, color: muted)),
        ),
        TextButton(
          onPressed: canClear ? () => _confirmClear(context, cubit) : null,
          child: Text(
            'Xoá tất cả',
            style: TextStyle(color: canClear ? AppColors.error : muted, fontWeight: FontWeight.w700),
          ),
        ),
      ],
    );
  }

  Future<void> _confirmClear(BuildContext context, OfflineLibraryCubit cubit) async {
    var confirmed = false;
    await CustomDialog.show(
      context: context,
      title: 'Xoá toàn bộ dữ liệu offline?',
      message: state.pendingCount > 0
          ? 'Còn ${state.pendingCount} bài chưa đồng bộ. Nếu xoá, các bài này sẽ không được tính.'
          : 'Mọi gói luyện tập, từ vựng và thẻ Wiki đã tải sẽ bị xoá khỏi máy.',
      type: DialogType.warning,
      confirmText: 'Xoá tất cả',
      cancelText: 'Huỷ',
      isDestructive: true,
      onConfirm: () => confirmed = true,
    );
    if (confirmed) await cubit.clearAll();
  }
}
