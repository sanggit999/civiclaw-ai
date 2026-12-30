import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../data/models.dart';
import '../chat/chat_view_model.dart';

/// Danh mục lĩnh vực; lỗi thì màn hình chỉ còn "Tất cả"
final domainsProvider = FutureProvider<List<DomainItem>>(
  (ref) => ref.watch(gatewayApiProvider).domains(),
  retry: (_, _) => null,
);

final searchProvider = NotifierProvider<SearchViewModel, SearchState>(SearchViewModel.new);

class SearchState {
  const SearchState({this.query = '', this.domain, this.busy = false, this.outcome, this.failure});

  final String query;
  final String? domain;
  final bool busy;
  final SearchOutcome? outcome;
  final ApiFailure? failure;
}

class SearchViewModel extends Notifier<SearchState> {
  /// Chỉ kết quả của lần tìm mới nhất được hiển thị
  int _turn = 0;

  @override
  SearchState build() => const SearchState();

  Future<void> search(String text) => _run(text.trim(), state.domain);

  Future<void> selectDomain(String? domain) => _run(state.query, domain);

  Future<void> _run(String query, String? domain) async {
    final turn = ++_turn;
    if (query.isEmpty) {
      state = SearchState(domain: domain);
      return;
    }
    state = SearchState(query: query, domain: domain, busy: true);
    try {
      final outcome = await ref.read(gatewayApiProvider).search(query: query, domain: domain);
      if (turn == _turn) state = SearchState(query: query, domain: domain, outcome: outcome);
    } on ApiFailure catch (failure) {
      if (turn == _turn) state = SearchState(query: query, domain: domain, failure: failure);
    }
  }
}
