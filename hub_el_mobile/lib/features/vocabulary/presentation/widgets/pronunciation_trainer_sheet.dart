import 'package:flutter/material.dart';
import 'package:flutter_bloc/flutter_bloc.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/network/dio_client_provider.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../../core/theme/app_spacing.dart';
import '../../data/datasources/pronunciation_remote_data_source.dart';
import '../../data/models/pronunciation_models.dart';
import '../../domain/entities/vocabulary_entities.dart';
import '../cubit/pronunciation_cubit.dart';
import '../cubit/pronunciation_state.dart';
import '../services/pronunciation_audio_player_service.dart';
import '../services/pronunciation_recorder_service.dart';

class PronunciationTrainerSheet extends StatelessWidget {
  const PronunciationTrainerSheet({super.key});

  /// Hiển thị BottomSheet Luyện phát âm AI với BlocProvider riêng theo từng từ vựng.
  static Future<void> show(
    BuildContext context, {
    required VocabularyItemEntity item,
    PronunciationCubit? cubitOverride,
  }) {
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.transparent,
      builder: (_) {
        if (cubitOverride != null) {
          return BlocProvider<PronunciationCubit>.value(
            value: cubitOverride,
            child: const PronunciationTrainerSheet(),
          );
        }

        final dioClient = resolveDioClient(context);
        return BlocProvider<PronunciationCubit>(
          create: (_) => PronunciationCubit(
            vocab: item,
            remoteDataSource: PronunciationRemoteDataSource(dioClient: dioClient),
            recorderService: PronunciationRecorderService(),
            audioPlayerService: PronunciationAudioPlayerService(),
          )..loadMetadata(),
          child: const PronunciationTrainerSheet(),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;

    return BlocBuilder<PronunciationCubit, PronunciationState>(
      builder: (context, state) {
        return Container(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.of(context).size.height * 0.9,
          ),
          decoration: BoxDecoration(
            color: isDark ? AppColors.darkSurface : Colors.white,
            borderRadius: const BorderRadius.vertical(top: Radius.circular(24)),
          ),
          child: SafeArea(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    margin: const EdgeInsets.only(top: 10, bottom: 6),
                    width: 44,
                    height: 4,
                    decoration: BoxDecoration(
                      color: isDark ? Colors.white24 : Colors.grey.shade300,
                      borderRadius: BorderRadius.circular(2),
                    ),
                  ),
                ),
                _buildHeader(context, state, isDark),
                Divider(
                  height: 1,
                  color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
                ),
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        if (state.metadataError != null) ...[
                          _buildMetadataErrorBanner(context, state, isDark),
                          AppSpacing.gapV12,
                        ],
                        _buildTargetWordCard(context, state, isDark),
                        AppSpacing.gapV12,
                        if (state.isLoadingMetadata)
                          _buildLoadingMetadataCard(isDark)
                        else if (!state.isSupportedEnglish)
                          _buildUnsupportedLanguageCard(state, isDark)
                        else ...[
                          if (state.metadata != null && !state.isConfigured) ...[
                            _buildUnconfiguredBanner(isDark),
                            AppSpacing.gapV12,
                          ],
                          _buildRecordingPanel(context, state, isDark),
                        ],
                        if (state.assessment != null) ...[
                          AppSpacing.gapV12,
                          _buildAssessmentResultCard(
                            context,
                            state,
                            state.assessment!,
                            isDark,
                          ),
                        ],
                        if (state.attemptHistory.isNotEmpty) ...[
                          AppSpacing.gapV12,
                          _buildAttemptHistoryCard(state, isDark),
                        ],
                        AppSpacing.gapV12,
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _buildHeader(
    BuildContext context,
    PronunciationState state,
    bool isDark,
  ) {
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 12, 12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    const Icon(
                      LucideIcons.mic,
                      size: 14,
                      color: Color(0xFF6366F1),
                    ),
                    const SizedBox(width: 6),
                    const Text(
                      'LUYỆN PHÁT ÂM AI',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 0.8,
                        color: Color(0xFF6366F1),
                      ),
                    ),
                    if (state.vocab.pos != null &&
                        state.vocab.pos!.trim().isNotEmpty) ...[
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 6,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: isDark
                              ? AppColors.darkCard
                              : Colors.grey.shade200,
                          borderRadius: BorderRadius.circular(5),
                        ),
                        child: Text(
                          state.vocab.pos!.trim().toUpperCase(),
                          style: TextStyle(
                            fontSize: 9,
                            fontWeight: FontWeight.w900,
                            color: isDark ? Colors.white70 : Colors.black54,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  state.vocab.word,
                  style: TextStyle(
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                    color: isDark ? Colors.white : Colors.black87,
                  ),
                ),
              ],
            ),
          ),
          if (state.isSupportedEnglish) ...[
            _AccentToggle(
              selectedAccent: state.accent,
              isDark: isDark,
              onSelect: (val) =>
                  context.read<PronunciationCubit>().setAccent(val),
            ),
            const SizedBox(width: 4),
          ],
          IconButton(
            icon: const Icon(LucideIcons.x, size: 20),
            tooltip: 'Đóng',
            onPressed: () => Navigator.of(context).pop(),
          ),
        ],
      ),
    );
  }

  Widget _buildMetadataErrorBanner(
    BuildContext context,
    PronunciationState state,
    bool isDark,
  ) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isDark
            ? Colors.red.withValues(alpha: 0.14)
            : const Color(0xFFFFF1F2),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isDark ? Colors.redAccent.withValues(alpha: 0.4) : const Color(0xFFFECDD3),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(
            LucideIcons.alertTriangle,
            size: 18,
            color: Colors.redAccent,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  state.metadataError ?? 'Lỗi tải dữ liệu phát âm.',
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: FontWeight.w600,
                    color: isDark ? const Color(0xFFFCA5A5) : const Color(0xFFBE123C),
                  ),
                ),
                const SizedBox(height: 6),
                InkWell(
                  onTap: () =>
                      context.read<PronunciationCubit>().loadMetadata(),
                  child: const Text(
                    'Thử tải lại',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: Color(0xFF6366F1),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTargetWordCard(
    BuildContext context,
    PronunciationState state,
    bool isDark,
  ) {
    final meta = state.metadata;
    final ipa = meta?.ipa;
    final ipaAvailable = meta?.ipaAvailable ?? false;
    final syllables = meta?.syllables;
    final stressIdx = meta?.primaryStressIndex;
    final contextSentence = state.effectiveContext;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      state.vocab.meaning,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: isDark ? Colors.white : Colors.black87,
                      ),
                    ),
                    const SizedBox(height: 8),
                    if (ipaAvailable && ipa != null && ipa.isNotEmpty)
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFF6366F1)
                                  .withValues(alpha: 0.14),
                              borderRadius: BorderRadius.circular(8),
                            ),
                            child: Text(
                              ipa,
                              style: const TextStyle(
                                fontFamily: 'monospace',
                                fontSize: 13,
                                fontWeight: FontWeight.w900,
                                color: Color(0xFF6366F1),
                              ),
                            ),
                          ),
                          if (syllables != null && syllables.isNotEmpty)
                            ...syllables.asMap().entries.map((entry) {
                              final isStress = entry.key == stressIdx;
                              return Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 7,
                                  vertical: 3,
                                ),
                                decoration: BoxDecoration(
                                  color: isStress
                                      ? const Color(0xFF6366F1)
                                      : (isDark
                                          ? AppColors.darkSurface
                                          : Colors.white),
                                  borderRadius: BorderRadius.circular(6),
                                  border: Border.all(
                                    color: isStress
                                        ? const Color(0xFF6366F1)
                                        : (isDark
                                            ? AppColors.darkBorder
                                            : Colors.grey.shade300),
                                  ),
                                ),
                                child: Text(
                                  isStress
                                      ? '${entry.value} (trọng âm)'
                                      : entry.value,
                                  style: TextStyle(
                                    fontFamily: 'monospace',
                                    fontSize: 11,
                                    fontWeight: isStress
                                        ? FontWeight.w800
                                        : FontWeight.w600,
                                    color: isStress
                                        ? Colors.white
                                        : (isDark
                                            ? Colors.white70
                                            : Colors.black87),
                                  ),
                                ),
                              );
                            }),
                        ],
                      )
                    else
                      Text(
                        'Chưa có phiên âm IPA đáng tin cậy — bạn vẫn có thể nghe mẫu và luyện phát âm.',
                        style: TextStyle(
                          fontSize: 11.5,
                          color: isDark
                              ? AppColors.darkTextMuted
                              : AppColors.lightTextMuted,
                        ),
                      ),
                  ],
                ),
              ),
              if (state.isSupportedEnglish) ...[
                const SizedBox(width: 10),
                ElevatedButton.icon(
                  onPressed: state.isLoadingReferenceAudio
                      ? null
                      : () => context
                          .read<PronunciationCubit>()
                          .playReferenceAudio(),
                  icon: state.isLoadingReferenceAudio
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(LucideIcons.volume2, size: 16),
                  label: Text(
                    'Nghe mẫu (${state.accent == 'en-US' ? 'US' : 'UK'})',
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF6366F1),
                    foregroundColor: Colors.white,
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 10,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ],
            ],
          ),
          if (contextSentence != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.only(left: 10),
              decoration: const BoxDecoration(
                border: Border(
                  left: BorderSide(color: Color(0xFF6366F1), width: 2.5),
                ),
              ),
              child: Text(
                contextSentence,
                style: TextStyle(
                  fontSize: 12.5,
                  fontStyle: FontStyle.italic,
                  height: 1.4,
                  color: isDark ? Colors.white70 : Colors.black54,
                ),
              ),
            ),
          ],
          if (state.isSupportedEnglish &&
              state.referenceAudioNote != null &&
              state.referenceAudioNote!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              state.referenceAudioNote!,
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w700,
                color: Color(0xFF6366F1),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildLoadingMetadataCard(bool isDark) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Row(
        children: [
          const SizedBox(
            width: 16,
            height: 16,
            child: CircularProgressIndicator(
              strokeWidth: 2,
              color: Color(0xFF6366F1),
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              'Đang kiểm tra ngôn ngữ từ vựng và dịch vụ đánh giá...',
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
                color: isDark ? Colors.white70 : Colors.black54,
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildUnsupportedLanguageCard(
    PronunciationState state,
    bool isDark,
  ) {
    final displayLang =
        state.metadata?.language ?? state.vocab.language ?? 'Chưa xác định';

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : const Color(0xFFF1F5F9),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade300,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                decoration: BoxDecoration(
                  color: Colors.amber.withValues(alpha: isDark ? 0.25 : 0.2),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  'Chưa hỗ trợ',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w900,
                    color: isDark
                        ? const Color(0xFFFCD34D)
                        : const Color(0xFF92400E),
                  ),
                ),
              ),
              Text(
                'Ngôn ngữ từ vựng: $displayLang',
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: isDark
                      ? AppColors.darkTextMuted
                      : AppColors.lightTextMuted,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            'Hiện tại hệ thống chỉ hỗ trợ đánh giá phát âm tiếng Anh.',
            style: TextStyle(
              fontSize: 13.5,
              fontWeight: FontWeight.w800,
              color: isDark ? Colors.white : Colors.black87,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            state.effectiveLanguageSupportMessage,
            style: TextStyle(
              fontSize: 12.5,
              color: isDark ? Colors.white70 : Colors.black54,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildUnconfiguredBanner(bool isDark) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark
            ? Colors.amber.withValues(alpha: 0.14)
            : const Color(0xFFFFFBEB),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isDark
              ? Colors.amber.withValues(alpha: 0.4)
              : const Color(0xFFFDE68A),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(
            LucideIcons.alertTriangle,
            size: 18,
            color: Color(0xFFD97706),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Chưa cấu hình dịch vụ đánh giá phát âm',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w900,
                    color: isDark
                        ? const Color(0xFFFDE68A)
                        : const Color(0xFF92400E),
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Máy chủ chưa kết nối engine đánh giá phát âm nên chưa thể chấm điểm. Bạn vẫn có thể nghe phát âm mẫu và tự ghi âm — phát lại để đối chiếu.',
                  style: TextStyle(
                    fontSize: 12,
                    color: isDark
                        ? const Color(0xFFFCD34D)
                        : const Color(0xFFB45309),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildRecordingPanel(
    BuildContext context,
    PronunciationState state,
    bool isDark,
  ) {
    final cubit = context.read<PronunciationCubit>();
    final isRecording =
        state.practiceStatus == PronunciationPracticeStatus.recording;
    final isRequestingPerm =
        state.practiceStatus == PronunciationPracticeStatus.requestingPermission;
    final isSubmitting =
        state.practiceStatus == PronunciationPracticeStatus.submitting;
    final isPermanentlyDenied = state.practiceStatus ==
        PronunciationPracticeStatus.permissionPermanentlyDenied;
    final hasClip = state.recordedClip != null;

    String statusLabel;
    if (isRecording) {
      statusLabel =
          'Đang ghi âm: ${(state.elapsedMs / 1000).toStringAsFixed(1)}s / ${state.maxDurationSeconds}.0s';
    } else if (isRequestingPerm) {
      statusLabel = 'Đang xin quyền truy cập micro...';
    } else if (isSubmitting) {
      statusLabel = 'Đang gửi & phân tích phát âm...';
    } else if (hasClip) {
      final clip = state.recordedClip!;
      statusLabel =
          'Đã ghi ${(clip.durationMs / 1000).toStringAsFixed(1)}s (WAV ${clip.sampleRate ~/ 1000}kHz)';
    } else {
      statusLabel = 'Nhấn Bắt đầu ghi âm khi bạn sẵn sàng';
    }

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Expanded(
                child: Text(
                  'GHI ÂM GIỌNG ĐỌC CỦA BẠN',
                  style: TextStyle(
                    fontSize: 11.5,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 0.6,
                  ),
                ),
              ),
              Text(
                statusLabel,
                style: TextStyle(
                  fontSize: 11.5,
                  fontWeight: FontWeight.w700,
                  color: isRecording
                      ? Colors.redAccent
                      : (isDark
                          ? AppColors.darkTextMuted
                          : AppColors.lightTextMuted),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (isRecording) ...[
                ElevatedButton.icon(
                  onPressed: () => cubit.stopRecording(),
                  icon: const Icon(LucideIcons.square, size: 15),
                  label: const Text(
                    'Dừng ghi âm',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 13),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFFE11D48),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
                OutlinedButton.icon(
                  onPressed: () => cubit.cancelRecording(),
                  icon: const Icon(LucideIcons.x, size: 15),
                  label: const Text(
                    'Hủy',
                    style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
                  ),
                  style: OutlinedButton.styleFrom(
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ] else ...[
                ElevatedButton.icon(
                  onPressed: (isRequestingPerm ||
                          isSubmitting ||
                          state.metadataError != null)
                      ? null
                      : () => cubit.startRecording(),
                  icon: isRequestingPerm
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(LucideIcons.mic, size: 16),
                  label: Text(
                    hasClip ? 'Thu lại' : 'Bắt đầu ghi âm',
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF6366F1),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ],
              if (hasClip && !isRecording) ...[
                OutlinedButton.icon(
                  onPressed:
                      isSubmitting ? null : () => cubit.togglePlayRecording(),
                  icon: Icon(
                    state.isPlayingRecording
                        ? LucideIcons.square
                        : LucideIcons.volume2,
                    size: 15,
                  ),
                  label: Text(
                    state.isPlayingRecording ? 'Dừng phát' : 'Nghe lại',
                    style: const TextStyle(
                      fontWeight: FontWeight.w700,
                      fontSize: 13,
                    ),
                  ),
                  style: OutlinedButton.styleFrom(
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
                ElevatedButton.icon(
                  onPressed: (isSubmitting ||
                          state.metadataError != null ||
                          !state.isConfigured)
                      ? null
                      : () => cubit.submitAssessment(),
                  icon: isSubmitting
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(LucideIcons.play, size: 15),
                  label: Text(
                    isSubmitting ? 'Đang chấm điểm...' : 'Chấm phát âm AI',
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                    ),
                  ),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF059669),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(12),
                    ),
                  ),
                ),
              ],
            ],
          ),
          if (state.errorMessage != null &&
              state.errorMessage!.trim().isNotEmpty) ...[
            const SizedBox(height: 12),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: isDark
                    ? Colors.red.withValues(alpha: 0.14)
                    : const Color(0xFFFFF1F2),
                borderRadius: BorderRadius.circular(12),
                border: Border.all(
                  color: isDark
                      ? Colors.redAccent.withValues(alpha: 0.4)
                      : const Color(0xFFFECDD3),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Icon(
                        LucideIcons.alertTriangle,
                        size: 16,
                        color: Colors.redAccent,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          state.errorMessage!,
                          style: TextStyle(
                            fontSize: 12.5,
                            fontWeight: FontWeight.w600,
                            color: isDark
                                ? const Color(0xFFFCA5A5)
                                : const Color(0xFFBE123C),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (isPermanentlyDenied) ...[
                    const SizedBox(height: 8),
                    ElevatedButton.icon(
                      onPressed: () => cubit.openAppSettings(),
                      icon: const Icon(LucideIcons.settings, size: 14),
                      label: const Text(
                        'Mở Cài đặt cấp quyền Micro',
                        style: TextStyle(
                          fontSize: 12,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF6366F1),
                        foregroundColor: Colors.white,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 8,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(10),
                        ),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildAssessmentResultCard(
    BuildContext context,
    PronunciationState state,
    NormalizedPronunciationAssessmentModel assessment,
    bool isDark,
  ) {
    final cubit = context.read<PronunciationCubit>();

    if (assessment.assessmentStatus ==
            PronunciationAssessmentStatus.unsupportedLanguage ||
        assessment.assessmentStatus ==
            PronunciationAssessmentStatus.unknownLanguage) {
      return _buildUnsupportedLanguageCard(state, isDark);
    }

    if (assessment.assessmentStatus != PronunciationAssessmentStatus.assessed ||
        assessment.overallScore == null) {
      return Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: isDark
              ? Colors.amber.withValues(alpha: 0.14)
              : const Color(0xFFFFFBEB),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: isDark
                ? Colors.amber.withValues(alpha: 0.4)
                : const Color(0xFFFDE68A),
          ),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              assessment.feedback.headline.isNotEmpty
                  ? assessment.feedback.headline
                  : 'Chưa thể chấm điểm',
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w900,
                color: isDark
                    ? const Color(0xFFFDE68A)
                    : const Color(0xFF92400E),
              ),
            ),
            if (assessment.feedback.summary.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text(
                assessment.feedback.summary,
                style: TextStyle(
                  fontSize: 12.5,
                  color: isDark ? Colors.white70 : Colors.black87,
                ),
              ),
            ],
            if (assessment.feedback.nextAttemptTips.isNotEmpty) ...[
              const SizedBox(height: 8),
              ...assessment.feedback.nextAttemptTips.map(
                (tip) => Padding(
                  padding: const EdgeInsets.only(bottom: 2),
                  child: Text(
                    '• $tip',
                    style: TextStyle(
                      fontSize: 12,
                      color: isDark ? Colors.white70 : Colors.black87,
                    ),
                  ),
                ),
              ),
            ],
          ],
        ),
      );
    }

    final score = assessment.overallScore!;
    final scoreColor = _scoreColor(score);

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 62,
                height: 62,
                decoration: BoxDecoration(
                  color: scoreColor.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: scoreColor.withValues(alpha: 0.45),
                    width: 2,
                  ),
                ),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      '$score',
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w900,
                        color: scoreColor,
                        height: 1.0,
                      ),
                    ),
                    Text(
                      '/100',
                      style: TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        color: scoreColor.withValues(alpha: 0.85),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 6,
                      runSpacing: 4,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          assessment.feedback.headline,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w900,
                            color: isDark ? Colors.white : Colors.black87,
                          ),
                        ),
                        if (assessment.scoreBand != null &&
                            assessment.scoreBand!.label.isNotEmpty)
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 8,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: scoreColor.withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  LucideIcons.award,
                                  size: 11,
                                  color: scoreColor,
                                ),
                                const SizedBox(width: 4),
                                Text(
                                  assessment.scoreBand!.label,
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.w800,
                                    color: scoreColor,
                                  ),
                                ),
                              ],
                            ),
                          ),
                      ],
                    ),
                    if (assessment.feedback.summary.isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        assessment.feedback.summary,
                        style: TextStyle(
                          fontSize: 12.5,
                          color: isDark ? Colors.white70 : Colors.black54,
                        ),
                      ),
                    ],
                    if (assessment.recognizedText != null &&
                        assessment.recognizedText!.trim().isNotEmpty) ...[
                      const SizedBox(height: 4),
                      Text(
                        'Hệ thống nhận diện: ${assessment.recognizedText!}',
                        style: TextStyle(
                          fontSize: 11.5,
                          fontWeight: FontWeight.w600,
                          color: isDark ? Colors.white60 : Colors.black54,
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: OutlinedButton.icon(
                  onPressed: () => cubit.startRecording(),
                  icon: const Icon(LucideIcons.refreshCw, size: 14),
                  label: const Text(
                    'Luyện lại',
                    style: TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5),
                  ),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: const Color(0xFF6366F1),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(10),
                    ),
                  ),
                ),
              ),
            ],
          ),
          if (assessment.accuracyScore != null ||
              assessment.completenessScore != null ||
              (!assessment.isSingleWord &&
                  assessment.fluencyScore != null)) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (assessment.accuracyScore != null)
                  _MetricChip(
                    label: 'Độ chính xác âm',
                    value: '${assessment.accuracyScore}/100',
                    isDark: isDark,
                  ),
                if (assessment.completenessScore != null)
                  _MetricChip(
                    label: 'Độ đầy đủ từ',
                    value: '${assessment.completenessScore}/100',
                    isDark: isDark,
                  ),
                if (!assessment.isSingleWord && assessment.fluencyScore != null)
                  _MetricChip(
                    label: 'Độ trôi chảy',
                    value: '${assessment.fluencyScore}/100',
                    isDark: isDark,
                  ),
              ],
            ),
          ],
          if (assessment.wordResults.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              'ĐÁNH GIÁ TỪNG TỪ',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w900,
                letterSpacing: 0.6,
                color: isDark
                    ? AppColors.darkTextMuted
                    : AppColors.lightTextMuted,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: assessment.wordResults.map((w) {
                final wordOk = w.errorType == 'None';
                final c = wordOk
                    ? const Color(0xFF059669)
                    : const Color(0xFFD97706);
                return Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: c.withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(color: c.withValues(alpha: 0.35)),
                  ),
                  child: Text(
                    w.accuracyScore != null
                        ? '${w.word} (${w.accuracyScore}%)'
                        : w.word,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: c,
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
          if (assessment.phonemeResults.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              'CHI TIẾT TỪNG ÂM VỊ (PHONEMES)',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w900,
                letterSpacing: 0.6,
                color: isDark
                    ? AppColors.darkTextMuted
                    : AppColors.lightTextMuted,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: assessment.phonemeResults
                  .map((p) => _PhonemeChip(phoneme: p, isDark: isDark))
                  .toList(),
            ),
          ],
          if (assessment.syllableResults != null &&
              assessment.syllableResults!.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text(
              'ĐÁNH GIÁ THEO ÂM TIẾT',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w900,
                letterSpacing: 0.6,
                color: isDark
                    ? AppColors.darkTextMuted
                    : AppColors.lightTextMuted,
              ),
            ),
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: assessment.syllableResults!.map((s) {
                final text = s.grapheme?.isNotEmpty == true
                    ? s.grapheme!
                    : s.syllable;
                return Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: isDark ? AppColors.darkSurface : const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color:
                          isDark ? AppColors.darkBorder : Colors.grey.shade300,
                    ),
                  ),
                  child: Text(
                    s.accuracyScore != null ? '$text ${s.accuracyScore}%' : text,
                    style: const TextStyle(
                      fontFamily: 'monospace',
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                );
              }).toList(),
            ),
          ],
          if (_hasCoachingFeedback(assessment.feedback)) ...[
            const SizedBox(height: 12),
            _buildCoachingBox(assessment.feedback, isDark),
          ],
        ],
      ),
    );
  }

  bool _hasCoachingFeedback(PronunciationFeedbackSummaryModel f) {
    return (f.syllableNote?.isNotEmpty ?? false) ||
        (f.stressNote?.isNotEmpty ?? false) ||
        f.phonemeTips.isNotEmpty ||
        f.nextAttemptTips.isNotEmpty;
  }

  Widget _buildCoachingBox(
    PronunciationFeedbackSummaryModel feedback,
    bool isDark,
  ) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkSurface : const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (feedback.syllableNote != null &&
              feedback.syllableNote!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                '• ${feedback.syllableNote!}',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: isDark
                      ? const Color(0xFFFCD34D)
                      : const Color(0xFFB45309),
                ),
              ),
            ),
          if (feedback.stressNote != null && feedback.stressNote!.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Text(
                '• ${feedback.stressNote!}',
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: isDark
                      ? const Color(0xFFFCD34D)
                      : const Color(0xFFB45309),
                ),
              ),
            ),
          if (feedback.phonemeTips.isNotEmpty) ...[
            Text(
              'GỢI Ý CHỈNH PHÁT ÂM:',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w900,
                color: isDark ? Colors.white70 : Colors.black87,
              ),
            ),
            const SizedBox(height: 4),
            ...feedback.phonemeTips.map((tip) {
              final isErr = tip.status == 'error';
              return Padding(
                padding: const EdgeInsets.only(bottom: 3),
                child: Text(
                  '[${isErr ? 'Cần chỉnh' : 'Chưa rõ'}] ${tip.message}',
                  style: TextStyle(
                    fontSize: 12,
                    color: isDark ? Colors.white70 : Colors.black87,
                  ),
                ),
              );
            }),
          ],
          if (feedback.nextAttemptTips.isNotEmpty) ...[
            const SizedBox(height: 6),
            const Text(
              'BƯỚC CẢI THIỆN TIẾP THEO:',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w900,
                color: Color(0xFF6366F1),
              ),
            ),
            const SizedBox(height: 4),
            ...feedback.nextAttemptTips.map(
              (tip) => Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Text(
                  '• $tip',
                  style: TextStyle(
                    fontSize: 12,
                    color: isDark ? Colors.white70 : Colors.black87,
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildAttemptHistoryCard(PronunciationState state, bool isDark) {
    final comp = state.attemptComparison;

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                LucideIcons.history,
                size: 14,
                color: Color(0xFF6366F1),
              ),
              const SizedBox(width: 6),
              const Expanded(
                child: Text(
                  'LỊCH SỬ TẠM THỜI TRONG PHIÊN',
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 0.6,
                  ),
                ),
              ),
            ],
          ),
          if (comp != null) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: isDark ? AppColors.darkSurface : Colors.white,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(
                  color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    comp.delta > 0
                        ? 'So với lần trước (${comp.previousScore} → ${comp.latestScore}): Cải thiện +${comp.delta} điểm'
                        : comp.delta == 0
                            ? 'So với lần trước (${comp.previousScore} → ${comp.latestScore}): Giữ nguyên điểm số'
                            : 'So với lần trước (${comp.previousScore} → ${comp.latestScore}): Giảm ${comp.delta.abs()} điểm',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                      color: comp.delta > 0
                          ? const Color(0xFF059669)
                          : (isDark ? Colors.white70 : Colors.black87),
                    ),
                  ),
                  if (comp.recurringWeakPhonemes.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      'Âm lặp lại lỗi nhiều lần: ${comp.recurringWeakPhonemes.map((s) => '/$s/').join(', ')}',
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w700,
                        color: Colors.redAccent,
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ],
          const SizedBox(height: 8),
          ...state.attemptHistory.asMap().entries.map((entry) {
            final idx = entry.key;
            final item = entry.value;
            return Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                decoration: BoxDecoration(
                  color: isDark ? AppColors.darkSurface : Colors.white,
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color:
                        isDark ? AppColors.darkBorder : Colors.grey.shade200,
                  ),
                ),
                child: Row(
                  children: [
                    Text(
                      '#${state.attemptHistory.length - idx}',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: isDark ? Colors.white38 : Colors.grey,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      item.attemptedAt,
                      style: const TextStyle(
                        fontSize: 11.5,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 6,
                        vertical: 2,
                      ),
                      decoration: BoxDecoration(
                        color: isDark
                            ? AppColors.darkCard
                            : Colors.grey.shade100,
                        borderRadius: BorderRadius.circular(4),
                      ),
                      child: Text(
                        item.accent,
                        style: const TextStyle(
                          fontSize: 10,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                    const Spacer(),
                    Text(
                      '${item.overallScore}/100',
                      style: const TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      item.bandLabel,
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: Color(0xFF6366F1),
                      ),
                    ),
                  ],
                ),
              ),
            );
          }),
        ],
      ),
    );
  }

  Color _scoreColor(int score) {
    if (score >= 90) return const Color(0xFF059669);
    if (score >= 75) return const Color(0xFF6366F1);
    if (score >= 60) return const Color(0xFFD97706);
    return const Color(0xFFE11D48);
  }
}

class _AccentToggle extends StatelessWidget {
  final String selectedAccent;
  final bool isDark;
  final ValueChanged<String> onSelect;

  const _AccentToggle({
    required this.selectedAccent,
    required this.isDark,
    required this.onSelect,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : const Color(0xFFF1F5F9),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade300,
        ),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          _buildOpt('en-US', 'US'),
          _buildOpt('en-GB', 'UK'),
        ],
      ),
    );
  }

  Widget _buildOpt(String value, String label) {
    final active = selectedAccent == value;
    return InkWell(
      onTap: () => onSelect(value),
      borderRadius: BorderRadius.circular(8),
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 5),
        decoration: BoxDecoration(
          color: active ? const Color(0xFF6366F1) : Colors.transparent,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          label,
          style: TextStyle(
            fontSize: 11,
            fontWeight: FontWeight.w800,
            color: active
                ? Colors.white
                : (isDark ? Colors.white70 : Colors.black87),
          ),
        ),
      ),
    );
  }
}

class _MetricChip extends StatelessWidget {
  final String label;
  final String value;
  final bool isDark;

  const _MetricChip({
    required this.label,
    required this.value,
    required this.isDark,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkSurface : const Color(0xFFF8FAFC),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(
          color: isDark ? AppColors.darkBorder : Colors.grey.shade200,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            label.toUpperCase(),
            style: TextStyle(
              fontSize: 9.5,
              fontWeight: FontWeight.w800,
              color:
                  isDark ? AppColors.darkTextMuted : AppColors.lightTextMuted,
            ),
          ),
          const SizedBox(height: 2),
          Text(
            value,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w900,
            ),
          ),
        ],
      ),
    );
  }
}

class _PhonemeChip extends StatelessWidget {
  final PhonemeAssessmentModel phoneme;
  final bool isDark;

  const _PhonemeChip({
    required this.phoneme,
    required this.isDark,
  });

  @override
  Widget build(BuildContext context) {
    final String label;
    final IconData icon;
    final Color color;

    if (phoneme.errorType == 'Omission') {
      label = 'Thiếu âm';
      icon = LucideIcons.alertCircle;
      color = const Color(0xFFE11D48);
    } else if (phoneme.errorType == 'Insertion') {
      label = 'Dư âm';
      icon = LucideIcons.alertTriangle;
      color = const Color(0xFFD97706);
    } else if (phoneme.errorType == 'Mispronunciation' ||
        (phoneme.accuracyScore != null && phoneme.accuracyScore! < 60)) {
      label = 'Cần chỉnh';
      icon = LucideIcons.xCircle;
      color = const Color(0xFFE11D48);
    } else if (phoneme.isUncertain ||
        phoneme.errorType == 'Uncertain' ||
        (phoneme.accuracyScore != null && phoneme.accuracyScore! < 75)) {
      label = 'Chưa rõ';
      icon = LucideIcons.alertCircle;
      color = const Color(0xFFD97706);
    } else {
      label = 'Đúng';
      icon = LucideIcons.checkCircle2;
      color = const Color(0xFF059669);
    }

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: isDark ? 0.16 : 0.08),
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: color.withValues(alpha: 0.35)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: color),
          const SizedBox(width: 5),
          Text(
            '/${phoneme.symbol}/',
            style: TextStyle(
              fontFamily: 'monospace',
              fontSize: 12.5,
              fontWeight: FontWeight.w900,
              color: color,
            ),
          ),
          if (phoneme.accuracyScore != null) ...[
            const SizedBox(width: 4),
            Text(
              '${phoneme.accuracyScore}%',
              style: TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w800,
                color: color,
              ),
            ),
          ],
          const SizedBox(width: 4),
          Text(
            '• $label',
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w800,
              color: color,
            ),
          ),
        ],
      ),
    );
  }
}
