import 'dart:async';
import 'package:flutter/material.dart';
import '../services/api.dart';
import '../services/live_events.dart';

/// Live incoming ride requests while online: route, system estimate (the
/// anchor drivers bid around), distance from the driver, bid slider.
class RequestsScreen extends StatefulWidget {
  const RequestsScreen({super.key});
  @override
  State<RequestsScreen> createState() => _RequestsScreenState();
}

class _RequestsScreenState extends State<RequestsScreen> {
  List<dynamic> _requests = [];
  bool _busy = false;
  double _radiusKm = 0; // geofence: only requests within this radius are offered
  StreamSubscription? _sub;
  Timer? _timer;
  final Map<int, double> _drafts = {};

  @override
  void initState() {
    super.initState();
    _refresh();
    try {
      Api.get('/settings').then((r) {
        if (mounted) setState(() => _radiusKm = ((r['geofenceKm'] as num?) ?? 0).toDouble());
      });
    } catch (_) {}
    _sub = LiveEvents.stream.listen((e) {
      if (['request:new', 'bid:new', 'request:matched', 'request:cancelled'].contains(e['type'])) _refresh();
    });
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => _refresh());
  }

  Future<void> _refresh() async {
    try {
      final r = await Api.get('/driver/open-requests');
      if (!mounted) return;
      setState(() => _requests = r['requests'] ?? []);
    } on ApiException catch (_) {}
  }

  Future<void> _bid(int requestId, double amount) async {
    setState(() => _busy = true);
    try {
      await Api.post('/bids', {'requestId': requestId, 'amount': amount.round()});
      await _refresh();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  void dispose() { _sub?.cancel(); _timer?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    if (_requests.isEmpty) {
      return SizedBox(height: 200, child: Center(child: Text(_radiusKm > 0
          ? 'No requests right now — you receive rides with pick-ups\nup to $_radiusKm km from your position (live service radius)'
          : 'Waiting for ride requests around Addis…')));
    }
    return Column(children: _requests.map((r) {
      // (system estimate is the anchor; offer column is now its backup)
      final estimate = (r['estimate'] as num).toDouble();
      final myBid = r['myBid'];
      final bidCount = r['bidCount'] ?? 0;
      final kmAway = r['kmAway'];
      final draft = _drafts[r['id']] ?? (myBid ?? estimate * 0.95).toDouble();
      return Card(child: Padding(
        padding: const EdgeInsets.all(10),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('${r['from']['name']} → ${r['to']['name']}',
              style: const TextStyle(fontWeight: FontWeight.bold)),
          Text('${r['categoryInfo'] != null ? '${r['categoryInfo']['icon']} ${r['categoryInfo']['name']} · ' : ''}'
              'estimate $estimate ETB · ${r['km']} km'
              '${kmAway != null ? ' · pickup $kmAway km from you (within ${r['geofence_km'] ?? _radiusKm} km)' : ''}',
              style: const TextStyle(color: Colors.grey)),
          if (bidCount > 0)
            Text('$bidCount bids · lowest ${r['minBid']} ETB',
                style: const TextStyle(fontSize: 12, color: Colors.grey)),
          const SizedBox(height: 8),
          Row(children: [
            Expanded(child: Slider(
              value: draft.clamp((estimate * 0.65), (estimate * 1.35)),
              min: (estimate * 0.65).roundToDouble(),
              max: (estimate * 1.35).roundToDouble(),
              divisions: 28,
              label: '${draft.round()} ETB',
              onChanged: (v) => setState(() => _drafts[r['id']] = v),
            )),
            Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
              Text('${draft.round()} ETB', style: const TextStyle(fontWeight: FontWeight.bold)),
              Text('${(draft - estimate).round() >= 0 ? '+' : ''}${(draft - estimate).round()} vs est.',
                  style: TextStyle(fontSize: 10, color: (draft - estimate) >= 0 ? Colors.red : Colors.green)),
            ]),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: _busy ? null : () => _bid(r['id'], _drafts[r['id']] ?? draft),
              child: Text(myBid != null ? 'Update' : 'Bid'),
            ),
          ]),
        ]),
      ));
    }).toList());
  }
}
