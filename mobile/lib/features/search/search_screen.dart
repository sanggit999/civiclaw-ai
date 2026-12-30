import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:material_ui/material_ui.dart';

import '../../config.dart';
import '../../data/models.dart';
import '../chat/source_sheet.dart';
import 'search_view_model.dart';

class SearchScreen extends ConsumerWidget {
  const SearchScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final search = ref.watch(searchProvider);
    final viewModel = ref.read(searchProvider.notifier);
    final domains = ref.watch(domainsProvider).value ?? const <DomainItem>[];
    final failure = search.failure;
    final hits = search.outcome?.hits ?? const <Source>[];

    return Scaffold(
      appBar: AppBar(title: const Text('Tra cứu')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: TextField(
              key: const Key('search-input'),
              textInputAction: TextInputAction.search,
              maxLength: AppConfig.maxQueryLength,
              onSubmitted: viewModel.search,
              decoration: const InputDecoration(
                labelText: 'Từ khoá',
                counterText: '',
                prefixIcon: Icon(Icons.search),
                border: OutlineInputBorder(),
              ),
            ),
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.all(12),
            child: Row(
              spacing: 8,
              children: [
                for (final (code, name) in [
                  (null, 'Tất cả'),
                  for (final domain in domains) (domain.code, domain.name),
                ])
                  ChoiceChip(
                    label: Text(name),
                    selected: search.domain == code,
                    onSelected: (_) => viewModel.selectDomain(code),
                  ),
              ],
            ),
          ),
          if (search.busy) const LinearProgressIndicator(),
          if (failure != null)
            ListTile(
              title: Text(failure.userMessage),
              trailing: failure.canRetry
                  ? TextButton(
                      onPressed: () => viewModel.search(search.query),
                      child: const Text('Thử lại'))
                  : null,
            ),
          if (search.outcome != null && hits.isEmpty)
            const ListTile(title: Text('Không tìm thấy điều luật phù hợp.')),
          Expanded(
            child: ListView(
              children: [
                for (final hit in hits)
                  ListTile(
                    title: Text(hit.fullReference),
                    subtitle: Text(hit.content, maxLines: 3, overflow: TextOverflow.ellipsis),
                    onTap: () => showSourceSheet(
                        context, Citation(fullReference: hit.fullReference), [hit]),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
