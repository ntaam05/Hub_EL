import 'package:equatable/equatable.dart';
import '../../domain/entities/adaptive_entities.dart';

enum InsightsStatus { initial, loading, success, disabled, failure }

class InsightsState extends Equatable {
  final InsightsStatus status;
  final AdaptiveOverview? overview;
  final LearningInsight? insight;
  final List<TopicRecommendation> recommendations;
  final List<TopicMastery> topics;
  final MasteryStatus? topicFilter;
  final TopicSort topicSort;
  final int topicPage;
  final bool hasMoreTopics;
  final bool isTopicsLoading;
  final String? topicsError;
  final String? errorMessage;

  const InsightsState({
    this.status = InsightsStatus.initial,
    this.overview,
    this.insight,
    this.recommendations = const [],
    this.topics = const [],
    this.topicFilter,
    this.topicSort = TopicSort.recent,
    this.topicPage = 1,
    this.hasMoreTopics = false,
    this.isTopicsLoading = false,
    this.topicsError,
    this.errorMessage,
  });

  InsightsState copyWith({
    InsightsStatus? status,
    AdaptiveOverview? overview,
    LearningInsight? insight,
    bool clearInsight = false,
    List<TopicRecommendation>? recommendations,
    List<TopicMastery>? topics,
    MasteryStatus? topicFilter,
    bool clearTopicFilter = false,
    TopicSort? topicSort,
    int? topicPage,
    bool? hasMoreTopics,
    bool? isTopicsLoading,
    String? topicsError,
    bool clearTopicsError = false,
    String? errorMessage,
    bool clearError = false,
  }) {
    return InsightsState(
      status: status ?? this.status,
      overview: overview ?? this.overview,
      insight: clearInsight ? null : (insight ?? this.insight),
      recommendations: recommendations ?? this.recommendations,
      topics: topics ?? this.topics,
      topicFilter: clearTopicFilter ? null : (topicFilter ?? this.topicFilter),
      topicSort: topicSort ?? this.topicSort,
      topicPage: topicPage ?? this.topicPage,
      hasMoreTopics: hasMoreTopics ?? this.hasMoreTopics,
      isTopicsLoading: isTopicsLoading ?? this.isTopicsLoading,
      topicsError: clearTopicsError ? null : (topicsError ?? this.topicsError),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }

  @override
  List<Object?> get props => [
        status,
        overview,
        insight,
        recommendations,
        topics,
        topicFilter,
        topicSort,
        topicPage,
        hasMoreTopics,
        isTopicsLoading,
        topicsError,
        errorMessage,
      ];
}
