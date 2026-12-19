import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../../../core/network/api_result.dart';
import '../../../../core/network/dio_client_provider.dart';
import '../../../../core/theme/app_colors.dart';
import '../../../learning/domain/entities/video_item_entity.dart';
import '../../../learning/presentation/screens/watch_screen.dart';
import '../../../practice/presentation/screens/practice_screen.dart';
import '../../data/adaptive_repository.dart';
import '../../data/models/adaptive_models.dart';
import '../widgets/adaptive_progress_chart.dart';
import 'adaptive_practice_screen.dart';

class AdaptiveInsightsScreen extends StatefulWidget {
  const AdaptiveInsightsScreen({super.key});

  @override
  State<AdaptiveInsightsScreen> createState() => _AdaptiveInsightsScreenState();
}

class _AdaptiveInsightsScreenState extends State<AdaptiveInsightsScreen> {
  late final AdaptiveRepository _repo;

  // Overview
  bool _loadingOverview = true;
  String? _overviewError;
  AdaptiveOverview? _overview;

  // AI Insight
  bool _loadingInsight = true;
  AdaptiveInsightData? _insight;

  // Recommendations
  bool _loadingRecs = true;
  List<TopicRecommendationItem> _recommendations = const [];
  final Map<int, List<RecommendedVideoItem>> _externalVideos = {};
  final Set<int> _loadingExternal = {};

  // Topics list
  String? _filterStatus;
  String _sort = 'score_asc';
  int _page = 1;
  bool _loadingTopics = true;
  bool _refreshingTopics = false;
  AdaptiveTopicsPage? _topicsPage;

  // Selected topic history
  int? _selectedTopicId;
  bool _loadingHistory = false;
  bool _refreshingHistory = false;
  AdaptiveTopicHistory? _topicHistory;

  @override
  void initState() {
    super.initState();
    _repo = AdaptiveRepository(resolveDioClient(context));
    _loadAll();
  }

  Future<void> _loadAll() async {
    await Future.wait([
      _fetchOverview(),
      _fetchInsight(),
      _fetchRecommendations(),
      _fetchTopics(),
    ]);
  }

  Future<void> _fetchOverview() async {
    setState(() {
      if (_overview == null) _loadingOverview = true;
      _overviewError = null;
    });
    final res = await _repo.getOverview();
    if (!mounted) return;
    if (res is ApiSuccess<AdaptiveOverview>) {
      final data = res.data;
      setState(() {
        _overview = data;
        _loadingOverview = false;
      });
      if (_selectedTopicId == null) {
        final firstId = data.weakest.isNotEmpty
            ? data.weakest.first.topicId
            : (data.strongest.isNotEmpty
                ? data.strongest.first.topicId
                : (data.lastSession?.changes.isNotEmpty == true
                    ? data.lastSession!.changes.first.topicId
                    : null));
        if (firstId != null) {
          _selectTopic(firstId);
        }
      } else {
        _fetchTopicHistory(_selectedTopicId!);
      }
    } else if (res is ApiFailure<AdaptiveOverview>) {
      setState(() {
        _overviewError = res.message;
        _loadingOverview = false;
      });
    }
  }

  Future<void> _fetchInsight() async {
    setState(() {
      if (_insight == null) _loadingInsight = true;
    });
    final res = await _repo.getInsight();
    if (!mounted) return;
    if (res is ApiSuccess<AdaptiveInsightData>) {
      setState(() {
        _insight = res.data;
        _loadingInsight = false;
      });
    } else {
      setState(() => _loadingInsight = false);
    }
  }

  Future<void> _fetchRecommendations() async {
    setState(() {
      if (_recommendations.isEmpty) _loadingRecs = true;
    });
    final res = await _repo.getRecommendations();
    if (!mounted) return;
    if (res is ApiSuccess<List<TopicRecommendationItem>>) {
      setState(() {
        _recommendations = res.data;
        _loadingRecs = false;
      });
    } else {
      setState(() => _loadingRecs = false);
    }
  }

  Future<void> _fetchTopics() async {
    setState(() {
      if (_topicsPage == null) {
        _loadingTopics = true;
      } else {
        _refreshingTopics = true;
      }
    });
    final res = await _repo.getTopics(
      status: _filterStatus,
      sort: _sort,
      page: _page,
      limit: 10,
    );
    if (!mounted) return;
    if (res is ApiSuccess<AdaptiveTopicsPage>) {
      setState(() {
        _topicsPage = res.data;
        _loadingTopics = false;
        _refreshingTopics = false;
      });
      if (_selectedTopicId == null && res.data.items.isNotEmpty) {
        _selectTopic(res.data.items.first.topicId);
      }
    } else {
      setState(() {
        _loadingTopics = false;
        _refreshingTopics = false;
      });
    }
  }

  void _selectTopic(int topicId) {
    if (_selectedTopicId == topicId && _topicHistory != null) return;
    setState(() {
      _selectedTopicId = topicId;
    });
    _fetchTopicHistory(topicId);
  }

  Future<void> _fetchTopicHistory(int topicId) async {
    setState(() {
      if (_topicHistory == null) {
        _loadingHistory = true;
      } else {
        _refreshingHistory = true;
      }
    });
    final res = await _repo.getTopicHistory(topicId);
    if (!mounted || _selectedTopicId != topicId) return;
    if (res is ApiSuccess<AdaptiveTopicHistory>) {
      setState(() {
        _topicHistory = res.data;
        _loadingHistory = false;
        _refreshingHistory = false;
      });
    } else {
      setState(() {
        _loadingHistory = false;
        _refreshingHistory = false;
      });
    }
  }

  Future<void> _loadExternalVideos(TopicRecommendationItem rec) async {
    if (_loadingExternal.contains(rec.topicId)) return;
    setState(() => _loadingExternal.add(rec.topicId));
    final exclude = rec.videos.map((v) => v.youtubeId).toList();
    final res = await _repo.getExternalRecommendations(rec.topicId, exclude: exclude);
    if (!mounted) return;
    setState(() => _loadingExternal.remove(rec.topicId));
    if (res is ApiSuccess<List<RecommendedVideoItem>>) {
      setState(() {
        _externalVideos[rec.topicId] = res.data;
      });
      if (res.data.isEmpty) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text('Không tìm thêm được video mới trên YouTube cho chủ đề này.'),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    } else if (res is ApiFailure<List<RecommendedVideoItem>>) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(res.message),
          backgroundColor: AppColors.error,
          behavior: SnackBarBehavior.floating,
        ),
      );
    }
  }

  Future<void> _openPractice({List<int>? topicIds, String? topicTitle}) async {
    final completed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (_) => AdaptivePracticeScreen(
          topicIds: topicIds,
          topicTitle: topicTitle,
        ),
      ),
    );
    if (completed == true && mounted) {
      _loadAll();
    }
  }

  void _openVideo(RecommendedVideoItem v) {
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => WatchScreen(
          video: VideoItemEntity(
            videoId: v.youtubeId,
            title: v.title,
            channelTitle: v.channelName ?? 'YouTube',
            thumbnailUrl: v.thumbnailUrl,
          ),
        ),
      ),
    );
  }

  ({String label, Color color}) _statusMeta(String status) {
    switch (status) {
      case 'MASTERED':
        return (label: 'Nắm vững', color: AppColors.success);
      case 'LEARNING':
        return (label: 'Đang học', color: AppColors.secondary);
      case 'WEAK':
        return (label: 'Cần cải thiện', color: AppColors.error);
      default:
        return (label: 'Mới', color: Colors.blueGrey);
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Scaffold(
      backgroundColor: isDark ? AppColors.darkBackground : AppColors.lightBackground,
      appBar: AppBar(
        title: const Text(
          'Phân Tích Học Tập',
          style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
        ),
        backgroundColor: isDark ? AppColors.darkSurface : Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(LucideIcons.arrowLeft, size: 20),
          onPressed: () => Navigator.of(context).pop(),
        ),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: TextButton.icon(
              onPressed: () => _openPractice(),
              icon: const Icon(LucideIcons.sparkles, size: 15),
              label: const Text(
                'Luyện tập',
                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
              ),
              style: TextButton.styleFrom(
                backgroundColor: AppColors.primary.withValues(alpha: 0.14),
                foregroundColor: isDark ? AppColors.primaryLight : AppColors.primary,
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
              ),
            ),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: _loadAll,
        child: _loadingOverview
            ? const Center(child: CircularProgressIndicator())
            : _overviewError != null
                ? _buildErrorState(isDark)
                : (_overview == null || _overview!.totalTopics == 0)
                    ? _buildEmptyState(isDark)
                    : _buildContent(isDark, _overview!),
      ),
    );
  }

  Widget _buildErrorState(bool isDark) {
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const SizedBox(height: 60),
        Icon(LucideIcons.alertCircle, size: 44, color: AppColors.error),
        const SizedBox(height: 12),
        Text(
          _overviewError ?? 'Không tải được dữ liệu phân tích.',
          textAlign: TextAlign.center,
          style: TextStyle(
            fontSize: 14,
            color: isDark ? AppColors.darkTextPrimary : AppColors.lightTextPrimary,
          ),
        ),
        const SizedBox(height: 16),
        Center(
          child: ElevatedButton.icon(
            onPressed: _loadAll,
            icon: const Icon(LucideIcons.refreshCw, size: 16),
            label: const Text('Thử lại'),
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.primary,
              foregroundColor: Colors.white,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildEmptyState(bool isDark) {
    return ListView(
      padding: const EdgeInsets.all(24),
      children: [
        const SizedBox(height: 48),
        Container(
          padding: const EdgeInsets.all(24),
          decoration: BoxDecoration(
            color: isDark ? AppColors.darkCard : Colors.white,
            borderRadius: BorderRadius.circular(24),
            border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
          ),
          child: Column(
            children: [
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.14),
                  shape: BoxShape.circle,
                ),
                child: const Icon(LucideIcons.brainCircuit, size: 36, color: AppColors.primary),
              ),
              const SizedBox(height: 14),
              Text(
                'Chưa có dữ liệu học tập',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w800,
                  color: isDark ? Colors.white : AppColors.lightTextPrimary,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Hãy xem video bài giảng và làm bài kiểm tra AI Quiz để hệ thống tự động phân tích điểm mạnh, lỗ hổng kiến thức và gợi ý lộ trình học cá nhân hóa cho bạn.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 13.5,
                  height: 1.5,
                  color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }

  Widget _buildContent(bool isDark, AdaptiveOverview data) {
    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 16, 16, 32),
      children: [
        // 1. Summary KPI Grid (2x2)
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 10,
          mainAxisSpacing: 10,
          childAspectRatio: 2.05,
          children: [
            _buildKpiTile(isDark, 'Chủ đề đã học', '${data.totalTopics}', LucideIcons.layers, AppColors.primary),
            _buildKpiTile(isDark, 'Câu đã trả lời', '${data.totalAttempts}', LucideIcons.helpCircle, AppColors.secondary),
            _buildKpiTile(isDark, 'Tỉ lệ đúng', '${data.correctRate.round()}%', LucideIcons.checkCircle2, AppColors.success),
            _buildKpiTile(
              isDark,
              'Thành thạo TB',
              data.averageMastery != null ? '${data.averageMastery!.round()}%' : '—',
              LucideIcons.trendingUp,
              AppColors.warning,
            ),
          ],
        ),
        const SizedBox(height: 14),

        // 2. Status Distribution Pills (tap to filter All Topics)
        _buildStatusChips(isDark, data.statusCounts),
        const SizedBox(height: 16),

        // 3. AI Insight Card
        _buildInsightCard(isDark),
        const SizedBox(height: 16),

        // 4. Recommendations Section
        _buildRecommendationsCard(isDark),
        const SizedBox(height: 16),

        // 4b. Weakest / Cần cải thiện section with "Cải thiện" button
        if (data.weakest.isNotEmpty) ...[
          _buildWeakestCard(isDark, data.weakest),
          const SizedBox(height: 16),
        ],

        // 5. Progress Chart Card
        _buildProgressCard(isDark),
        const SizedBox(height: 16),

        // 6. Recent Session Changes (if any)
        if (data.lastSession != null && data.lastSession!.changes.isNotEmpty) ...[
          _buildLastSessionCard(isDark, data.lastSession!),
          const SizedBox(height: 16),
        ],

        // 7. All Topics Section
        _buildAllTopicsCard(isDark),
      ],
    );
  }

  Widget _buildKpiTile(bool isDark, String label, String value, IconData icon, Color color) {
    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
      ),
      child: Row(
        children: [
          Container(
            padding: const EdgeInsets.all(8),
            decoration: BoxDecoration(
              color: color.withValues(alpha: 0.14),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Icon(icon, size: 18, color: color),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  value,
                  style: TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w800,
                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
                  ),
                ),
                Text(
                  label,
                  style: TextStyle(
                    fontSize: 11,
                    color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                  ),
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildStatusChips(bool isDark, Map<String, int> counts) {
    const statuses = ['WEAK', 'LEARNING', 'MASTERED', 'NEW'];
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: statuses.map((s) {
          final meta = _statusMeta(s);
          final count = counts[s] ?? 0;
          final active = _filterStatus == s;
          return Padding(
            padding: const EdgeInsets.only(right: 8),
            child: InkWell(
              onTap: () {
                setState(() {
                  _filterStatus = active ? null : s;
                  _page = 1;
                });
                _fetchTopics();
              },
              borderRadius: BorderRadius.circular(999),
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
                decoration: BoxDecoration(
                  color: active
                      ? meta.color.withValues(alpha: 0.22)
                      : (isDark ? AppColors.darkCard : Colors.white),
                  borderRadius: BorderRadius.circular(999),
                  border: Border.all(
                    color: active ? meta.color : (isDark ? AppColors.darkBorder : AppColors.lightBorder),
                    width: active ? 1.5 : 1,
                  ),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(color: meta.color, shape: BoxShape.circle),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      '${meta.label} ($count)',
                      style: TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                        color: active ? meta.color : (isDark ? Colors.white : AppColors.lightTextPrimary),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          );
        }).toList(),
      ),
    );
  }

  Widget _buildInsightCard(bool isDark) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: AppColors.primary.withValues(alpha: isDark ? 0.35 : 0.25),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(LucideIcons.sparkles, size: 17, color: AppColors.primary),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Nhận xét từ trợ lý học tập',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
                  ),
                ),
              ),
              if (_insight?.isReady == true && _insight?.source != null)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                  decoration: BoxDecoration(
                    color: AppColors.primary.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    _insight!.source == 'AI' ? 'AI' : 'Tự động',
                    style: TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w800,
                      color: isDark ? AppColors.primaryLight : AppColors.primary,
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loadingInsight)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (_insight == null || !_insight!.isReady)
            Text(
              'Hoàn thành thêm ít nhất 1 bài kiểm tra để trợ lý AI tổng hợp nhận xét chi tiết cho bạn.',
              style: TextStyle(
                fontSize: 13,
                height: 1.45,
                color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
              ),
            )
          else ...[
            Text(
              _insight!.summary,
              style: TextStyle(
                fontSize: 13.5,
                height: 1.5,
                color: isDark ? Colors.white : AppColors.lightTextPrimary,
              ),
            ),
            if (_insight!.strengths.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                'Điểm mạnh',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                  color: AppColors.success,
                ),
              ),
              const SizedBox(height: 4),
              ..._insight!.strengths.map(
                (s) => Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text('• ', style: TextStyle(color: AppColors.success, fontWeight: FontWeight.bold)),
                      Expanded(
                        child: Text(
                          s,
                          style: TextStyle(
                            fontSize: 13,
                            height: 1.4,
                            color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            if (_insight!.focus.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                'Cần tập trung',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                  color: AppColors.warning,
                ),
              ),
              const SizedBox(height: 4),
              ..._insight!.focus.map(
                (f) => Padding(
                  padding: const EdgeInsets.only(bottom: 6),
                  child: RichText(
                    text: TextSpan(
                      style: TextStyle(
                        fontSize: 13,
                        height: 1.4,
                        color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                      ),
                      children: [
                        TextSpan(
                          text: '${f.topic}: ',
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            color: isDark ? Colors.white : AppColors.lightTextPrimary,
                          ),
                        ),
                        TextSpan(text: f.advice),
                      ],
                    ),
                  ),
                ),
              ),
            ],
            if (_insight!.nextSteps.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                'Bước tiếp theo',
                style: TextStyle(
                  fontSize: 12.5,
                  fontWeight: FontWeight.w800,
                  color: isDark ? AppColors.secondaryLight : AppColors.secondary,
                ),
              ),
              const SizedBox(height: 4),
              ..._insight!.nextSteps.map(
                (step) => Padding(
                  padding: const EdgeInsets.only(bottom: 4),
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Icon(LucideIcons.arrowRight, size: 13, color: AppColors.secondary),
                      const SizedBox(width: 6),
                      Expanded(
                        child: Text(
                          step,
                          style: TextStyle(
                            fontSize: 13,
                            height: 1.4,
                            color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ],
        ],
      ),
    );
  }

  Widget _buildRecommendationsCard(bool isDark) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.warning.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(LucideIcons.compass, size: 17, color: AppColors.warning),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  'Gợi ý học tiếp',
                  style: TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w800,
                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loadingRecs)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 16),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (_recommendations.isEmpty)
            Text(
              'Bạn đang làm rất tốt! Hiện chưa có chủ đề nào cần ôn tập khẩn cấp.',
              style: TextStyle(
                fontSize: 13,
                color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
              ),
            )
          else
            ..._recommendations.map((rec) => _buildRecTopicItem(isDark, rec)),
        ],
      ),
    );
  }

  Widget _buildRecTopicItem(bool isDark, TopicRecommendationItem rec) {
    final meta = _statusMeta(rec.status);
    final extVideos = _externalVideos[rec.topicId] ?? const [];
    final allVideos = [...rec.videos, ...extVideos];
    final isLoadingExt = _loadingExternal.contains(rec.topicId);

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkSurface : Colors.grey.shade50,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: isDark ? AppColors.darkBorder : Colors.grey.shade200),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  rec.name,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w800,
                    color: isDark ? Colors.white : AppColors.lightTextPrimary,
                  ),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: meta.color.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(999),
                ),
                child: Text(
                  '${rec.masteryScore.round()}%',
                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: meta.color),
                ),
              ),
            ],
          ),
          if (rec.needsSpacedReview) ...[
            const SizedBox(height: 5),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(
                color: AppColors.warning.withValues(alpha: 0.15),
                borderRadius: BorderRadius.circular(999),
              ),
              child: Text(
                rec.daysSinceLastPractice != null
                    ? 'Cần ôn lại (${rec.daysSinceLastPractice} ngày chưa luyện)'
                    : 'Cần ôn lại định kỳ',
                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: AppColors.warning),
              ),
            ),
          ],
          const SizedBox(height: 6),
          Text(
            rec.reason,
            style: TextStyle(
              fontSize: 12.5,
              height: 1.4,
              color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
            ),
          ),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: isLoadingExt ? null : () => _loadExternalVideos(rec),
            icon: isLoadingExt
                ? const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(LucideIcons.video, size: 13),
            label: const Text('Tìm thêm video trên YouTube', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600)),
            style: OutlinedButton.styleFrom(
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 7),
              minimumSize: Size.zero,
              tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
            ),
          ),
          if (allVideos.isNotEmpty) ...[
            const SizedBox(height: 10),
            ...allVideos.map((v) => _buildRecVideoTile(isDark, v)),
          ],
        ],
      ),
    );
  }

  Widget _buildRecVideoTile(bool isDark, RecommendedVideoItem v) {
    return InkWell(
      onTap: () => _openVideo(v),
      borderRadius: BorderRadius.circular(10),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(8),
              child: Image.network(
                v.thumbnailUrl,
                width: 86,
                height: 50,
                fit: BoxFit.cover,
                errorBuilder: (context, error, stackTrace) => Container(
                  width: 86,
                  height: 50,
                  color: Colors.black26,
                  child: const Icon(LucideIcons.video, size: 18, color: Colors.white54),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    v.title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w700,
                      color: isDark ? Colors.white : AppColors.lightTextPrimary,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    v.playlistTitle != null && v.playlistTitle!.isNotEmpty
                        ? 'Khóa học: ${v.playlistTitle}'
                        : v.reason,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      fontSize: 11,
                      color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                    ),
                  ),
                ],
              ),
            ),
            const Icon(LucideIcons.chevronRight, size: 16, color: Colors.grey),
          ],
        ),
      ),
    );
  }

  Widget _buildWeakestCard(bool isDark, List<AdaptiveTopicItem> weakest) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(
          color: AppColors.error.withValues(alpha: isDark ? 0.35 : 0.25),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.error.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(LucideIcons.target, size: 17, color: AppColors.error),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Cần cải thiện',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: isDark ? Colors.white : AppColors.lightTextPrimary,
                      ),
                    ),
                    Text(
                      'Bấm Cải thiện để làm lại câu hỏi và đánh giá lại kết quả',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          ...weakest.map((t) {
            return Container(
              margin: const EdgeInsets.only(bottom: 8),
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: isDark ? AppColors.darkSurface : Colors.grey.shade50,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: isDark ? AppColors.darkBorder : Colors.grey.shade200),
              ),
              child: Row(
                children: [
                  Expanded(
                    child: InkWell(
                      onTap: () => _selectTopic(t.topicId),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            t.name,
                            style: TextStyle(
                              fontSize: 13.5,
                              fontWeight: FontWeight.w700,
                              color: isDark ? Colors.white : AppColors.lightTextPrimary,
                            ),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${t.masteryScore.round()}% • Đúng ${t.correctCount}/${t.attemptsCount} câu',
                            style: const TextStyle(
                              fontSize: 11.5,
                              fontWeight: FontWeight.w700,
                              color: AppColors.error,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  ElevatedButton.icon(
                    onPressed: () async {
                      await Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => PracticeScreen(
                            highlightTitle: t.name,
                            showAppBar: true,
                          ),
                        ),
                      );
                      if (mounted) _loadAll();
                    },
                    icon: const Icon(LucideIcons.rotateCw, size: 13),
                    label: const Text('Cải thiện', style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700)),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: AppColors.error,
                      foregroundColor: Colors.white,
                      padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
                      minimumSize: Size.zero,
                      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                    ),
                  ),
                ],
              ),
            );
          }),
        ],
      ),
    );
  }

  Widget _buildProgressCard(bool isDark) {
    final topicTitle = _topicHistory != null
        ? 'Tiến bộ: ${_topicHistory!.topicName}'
        : 'Tiến bộ theo chủ đề';

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.secondary.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(LucideIcons.brainCircuit, size: 17, color: AppColors.secondary),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      topicTitle,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: isDark ? Colors.white : AppColors.lightTextPrimary,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    Text(
                      'Tỉ lệ thành thạo (0–100%) sau mỗi lần học',
                      style: TextStyle(
                        fontSize: 11.5,
                        color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          if (_loadingHistory && _topicHistory == null)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 28),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (_topicHistory == null)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Text(
                'Chọn một chủ đề bên dưới để xem biểu đồ tiến bộ.',
                style: TextStyle(
                  fontSize: 13,
                  color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                ),
              ),
            )
          else
            AdaptiveProgressChart(
              history: _topicHistory!.history,
              isRefreshing: _refreshingHistory,
            ),
        ],
      ),
    );
  }

  Widget _buildLastSessionCard(bool isDark, AdaptiveLastSession session) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.success.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(LucideIcons.activity, size: 17, color: AppColors.success),
              ),
              const SizedBox(width: 10),
              Text(
                'Phiên học gần nhất',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: isDark ? Colors.white : AppColors.lightTextPrimary,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          ...session.changes.map((c) {
            final positive = c.delta >= 0;
            return InkWell(
              onTap: () => _selectTopic(c.topicId),
              borderRadius: BorderRadius.circular(10),
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 4),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        c.name,
                        style: TextStyle(
                          fontSize: 13.5,
                          fontWeight: FontWeight.w600,
                          color: isDark ? Colors.white : AppColors.lightTextPrimary,
                        ),
                      ),
                    ),
                    Text(
                      '${c.scoreBefore.round()} → ${c.scoreAfter.round()}',
                      style: TextStyle(
                        fontSize: 12,
                        color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Text(
                      '${positive ? '+' : ''}${c.delta.toStringAsFixed(1)}',
                      style: TextStyle(
                        fontSize: 12.5,
                        fontWeight: FontWeight.w800,
                        color: positive ? AppColors.success : AppColors.error,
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

  Widget _buildAllTopicsCard(bool isDark) {
    final pageData = _topicsPage;
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: isDark ? AppColors.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: isDark ? AppColors.darkBorder : AppColors.lightBorder),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                padding: const EdgeInsets.all(7),
                decoration: BoxDecoration(
                  color: AppColors.primary.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(LucideIcons.target, size: 17, color: AppColors.primary),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Tất cả chủ đề',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: isDark ? Colors.white : AppColors.lightTextPrimary,
                      ),
                    ),
                    if (_filterStatus != null)
                      Text(
                        'Đang lọc: ${_statusMeta(_filterStatus!).label}',
                        style: TextStyle(fontSize: 11.5, color: _statusMeta(_filterStatus!).color),
                      ),
                  ],
                ),
              ),
              if (_filterStatus != null)
                TextButton(
                  onPressed: () {
                    setState(() {
                      _filterStatus = null;
                      _page = 1;
                    });
                    _fetchTopics();
                  },
                  child: const Text('Bỏ lọc', style: TextStyle(fontSize: 12)),
                ),
              DropdownButton<String>(
                value: _sort,
                underline: const SizedBox.shrink(),
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: isDark ? Colors.white : AppColors.lightTextPrimary,
                ),
                dropdownColor: isDark ? AppColors.darkSurface : Colors.white,
                items: const [
                  DropdownMenuItem(value: 'score_asc', child: Text('Thấp → Cao')),
                  DropdownMenuItem(value: 'score_desc', child: Text('Cao → Thấp')),
                  DropdownMenuItem(value: 'recent', child: Text('Gần nhất')),
                ],
                onChanged: (val) {
                  if (val == null) return;
                  setState(() {
                    _sort = val;
                    _page = 1;
                  });
                  _fetchTopics();
                },
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (_loadingTopics && pageData == null)
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 20),
              child: Center(child: CircularProgressIndicator(strokeWidth: 2)),
            )
          else if (pageData == null || pageData.items.isEmpty)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 16),
              child: Center(
                child: Text(
                  'Không có chủ đề nào ở trạng thái này.',
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                  ),
                ),
              ),
            )
          else ...[
            AnimatedOpacity(
              duration: const Duration(milliseconds: 180),
              opacity: _refreshingTopics ? 0.55 : 1.0,
              child: Column(
                children: pageData.items.map((t) {
                  final meta = _statusMeta(t.status);
                  final isSelected = t.topicId == _selectedTopicId;
                  return Container(
                    margin: const EdgeInsets.only(bottom: 8),
                    decoration: BoxDecoration(
                      color: isSelected
                          ? AppColors.primary.withValues(alpha: isDark ? 0.16 : 0.08)
                          : (isDark ? AppColors.darkSurface : Colors.grey.shade50),
                      borderRadius: BorderRadius.circular(14),
                      border: Border.all(
                        color: isSelected
                            ? AppColors.primary
                            : (isDark ? AppColors.darkBorder : Colors.grey.shade200),
                      ),
                    ),
                    child: InkWell(
                      onTap: () => _selectTopic(t.topicId),
                      borderRadius: BorderRadius.circular(14),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    t.name,
                                    style: TextStyle(
                                      fontSize: 13.5,
                                      fontWeight: FontWeight.w700,
                                      color: isDark ? Colors.white : AppColors.lightTextPrimary,
                                    ),
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    '${t.attemptsCount} câu • Đúng ${t.correctRate.round()}%${t.category != null ? ' • ${t.category}' : ''}',
                                    style: TextStyle(
                                      fontSize: 11.5,
                                      color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            Container(
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
                              decoration: BoxDecoration(
                                color: meta.color.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                '${t.masteryScore.round()}%',
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w800,
                                  color: meta.color,
                                ),
                              ),
                            ),
                            const SizedBox(width: 6),
                            IconButton(
                              tooltip: 'Luyện chủ đề này',
                              icon: Icon(
                                LucideIcons.playCircle,
                                size: 20,
                                color: isDark ? AppColors.primaryLight : AppColors.primary,
                              ),
                              padding: EdgeInsets.zero,
                              constraints: const BoxConstraints(minWidth: 32, minHeight: 32),
                              onPressed: () => _openPractice(
                                topicIds: [t.topicId],
                                topicTitle: t.name,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  );
                }).toList(),
              ),
            ),
            if (pageData.totalPages > 1) ...[
              const SizedBox(height: 8),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  IconButton(
                    onPressed: _page > 1
                        ? () {
                            setState(() => _page--);
                            _fetchTopics();
                          }
                        : null,
                    icon: const Icon(LucideIcons.chevronLeft, size: 18),
                  ),
                  Text(
                    'Trang ${pageData.page} / ${pageData.totalPages}',
                    style: TextStyle(
                      fontSize: 12.5,
                      fontWeight: FontWeight.w600,
                      color: isDark ? AppColors.darkTextSecondary : AppColors.lightTextSecondary,
                    ),
                  ),
                  IconButton(
                    onPressed: _page < pageData.totalPages
                        ? () {
                            setState(() => _page++);
                            _fetchTopics();
                          }
                        : null,
                    icon: const Icon(LucideIcons.chevronRight, size: 18),
                  ),
                ],
              ),
            ],
          ],
        ],
      ),
    );
  }
}
