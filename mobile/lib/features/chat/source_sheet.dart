import 'package:material_ui/material_ui.dart';

import '../../data/models.dart';

/// Tấm trượt hiện nguyên văn điều luật
void showSourceSheet(BuildContext context, Citation citation, List<Source> sources) {
  showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (context) => SafeArea(
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (sources.isEmpty) ...[
              Text(citation.fullReference, style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 12),
              const Text('Chưa có nguyên văn cho trích dẫn này.'),
            ],
            for (final source in sources) ...[
              Text(source.fullReference, style: Theme.of(context).textTheme.titleMedium),
              const SizedBox(height: 12),
              SelectableText(source.content),
              const SizedBox(height: 20),
            ],
          ],
        ),
      ),
    ),
  );
}
