import 'package:flutter_bloc/flutter_bloc.dart';
import '../../../../core/network/api_result.dart';
import '../../data/datasources/adaptive_remote_data_source.dart';
import '../../domain/entities/adaptive_entities.dart';
import '../../domain/repositories/adaptive_repository.dart';
import 'insights_state.dart';

class InsightsCubit extends Cubit<InsightsState> {
  static const int pageSize = 20;

  final IAdaptiveRepository repository;
  int _topicRequest = 0;

  InsightsCubit({required this.repository}) : super(const InsightsState());

  Future<void> load({bool showLoading = true}) async {
    if (showLoading || state.overview == null) {
      emit(state.copyWith(status: InsightsStatus.loading, clearError: true));
    }

    final overviewResult = await repository.getOverview();
    if (isClosed) return;

    switch (overviewResult) {
      case ApiFailure(:final code, :final message):
        if (!showLoading && state.status == InsightsStatus.success && code != AdaptiveErrorCodes.featureDisabled) {
          emit(state.copyWith(errorMessage: message));
          return;
        }
        emit(state.copyWith(
          status: code == AdaptiveErrorCodes.featureDisabled ? InsightsStatus.disabled : InsightsStatus.failure,
          errorMessage: message,
        ));
        return;
      case ApiSuccess(:final data):
        if (data.isEmpty) {
          emit(state.copyWith(
            status: InsightsStatus.success,
            overview: data,
            clearInsight: true,
            recommendations: const [],
            topics: const [],
            hasMoreTopics: false,
            clearError: true,
          ));
          return;
        }

        final results = await Future.wait([
          repository.getInsight(),
          repository.getRecommendations(),
          repository.getTopics(status: state.topicFilter, sort: state.topicSort, page: 1, limit: pageSize),
        ]);
        if (isClosed) return;

        final insightResult = results[0] as ApiResult<LearningInsight?>;
        final recommendationResult = results[1] as ApiResult<List<TopicRecommendation>>;
        final topicResult = results[2] as ApiResult<TopicPage>;
        final topicPage = topicResult.dataOrNull;

        emit(InsightsState(
          status: InsightsStatus.success,
          overview: data,
          insight: insightResult.dataOrNull,
          recommendations: recommendationResult.dataOrNull ?? const [],
          topics: topicPage?.items ?? const [],
          topicFilter: state.topicFilter,
          topicSort: state.topicSort,
          topicPage: topicPage?.page ?? 1,
          hasMoreTopics: topicPage?.hasMore ?? false,
          topicsError: topicResult is ApiFailure<TopicPage> ? topicResult.message : null,
        ));
    }
  }

  Future<void> refresh() => load(showLoading: false);

  Future<void> changeFilter(MasteryStatus? filter) async {
    if (filter == state.topicFilter) return;
    emit(state.copyWith(topicFilter: filter, clearTopicFilter: filter == null));
    await _loadTopics(reset: true);
  }

  Future<void> changeSort(TopicSort sort) async {
    if (sort == state.topicSort) return;
    emit(state.copyWith(topicSort: sort));
    await _loadTopics(reset: true);
  }

  Future<void> loadMoreTopics() async {
    if (!state.hasMoreTopics || state.isTopicsLoading) return;
    await _loadTopics(reset: false);
  }

  Future<void> _loadTopics({required bool reset}) async {
    final request = ++_topicRequest;
    final page = reset ? 1 : state.topicPage + 1;
    emit(state.copyWith(
      isTopicsLoading: true,
      clearTopicsError: true,
      topics: reset ? const [] : state.topics,
      hasMoreTopics: reset ? false : state.hasMoreTopics,
    ));

    final result = await repository.getTopics(
      status: state.topicFilter,
      sort: state.topicSort,
      page: page,
      limit: pageSize,
    );
    if (isClosed || request != _topicRequest) return;

    switch (result) {
      case ApiSuccess(:final data):
        emit(state.copyWith(
          topics: reset ? data.items : [...state.topics, ...data.items],
          topicPage: data.page,
          hasMoreTopics: data.hasMore,
          isTopicsLoading: false,
        ));
      case ApiFailure(:final message):
        emit(state.copyWith(isTopicsLoading: false, topicsError: message));
    }
  }
}
