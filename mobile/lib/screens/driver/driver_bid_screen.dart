import 'dart:async';
import 'package:flutter/material.dart';
import '../../services/api.dart';
import '../../services/live_events.dart';
import 'driver_ride_screen.dart';

/// While online: shows incoming ride requests (customer offer vs estimate)
/// and lets the driver bid. Also shows own active trip (won ride).
class DriverBidScreen extends StatefulWidget {
  const DriverBidScreen({super.key, this.embedded = false});
  final bool embedded;
  @override
  State<DriverBidScreen> createState() => _DriverBidScreenState();
}

class _DriverBidScreenState extends State<DriverBidScreen> {
  List<dynamic> _requests = [];
  bool _busy = false;
  bool _online = true;
  StreamSubscription? _sub;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _refresh();
    _sub = LiveEvents.stream.listen((e) {
      if (['request:new', 'bid:new', 'request:matched', 'request:cancelled']
          .contains(e['type'])) _refresh();
    });
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => _refresh());
  }

  Future<void> _refresh() async {
    try {
      final r = await Api.get('/driver/open-requests');
      if (!mounted) return;
      setState(() { _requests = r['requests'] ?? []; _online = r['online'] ?? false; });
      // if we have an active trip, show the won-ride screen
      final won = await Api.get('/driver/won-ride');
      if (won['trip'] != null && mounted) {
        Navigator.pushReplacement(context, MaterialPageRoute(
            builder: (_) => const DriverRideScreen()));
      }
    } on ApiException catch (_) {}
  }

  Future<void> _bid(int requestId, double amount) async {
    setState(() => _busy = true);
    try {
      await Api.post('/bids', {'requestId': requestId, 'amount': amount.round()});
      await _refresh();
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  void dispose() { _sub?.cancel(); _timer?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    return Column(children: [
      Expanded(child: _requests.isEmpty
          ? const Center(child: Text('Waiting for ride requests around Addis…'))
          : ListView.builder(
        padding: const EdgeInsets.all(10),
        itemCount: _requests.length,
        itemBuilder: (_, i) {
          final r = _requests[i];
          final offer = (r['offer'] as num).toDouble();
          final estimate = (r['estimate'] as num).toDouble();
          final myBid = r['myBid'];
          final bidCount = r['bidCount'] ?? 0;
          final minBid = r['minBid'];
          final bid = (myBid ?? offer).toDouble();
          return Card(child: Padding(
            padding: const EdgeInsets.all(10),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${r['fromName']} → ${r['toName']}',
                  style: const TextStyle(fontWeight: FontWeight.bold)),
              Text('${r['customerName']} offers $offer ETB · estimate $estimate ETB · ${r['km']} km',
                  style: const TextStyle(color: Colors.grey)),
              if (bidCount > 0)
                Text('$bidCount bids · lowest $minBid ETB',
                    style: const TextStyle(fontSize: 12, color: Colors.grey)),
              const SizedBox(height: 8),
              Row(children: [
                Expanded(
                  child: Slider(
                    value: bid,
                    min: (offer * 0.6).roundToDouble(),
                    max: (estimate * 1.5).roundToDouble(),
                    divisions: 30,
                    label: '${bid.round()} ETB',
                    onChanged: (v) {
                      setState(() {
                        // store draft bid per request in a local map
                        _drafts[requestId] = v;
                      });
                    },
                  ),
                ),
                Text('${_drafts[requestId]?.round() ?? bid.round()} ETB',
                    style: const TextStyle(fontWeight: FontWeight.bold)),
                const SizedBox(width: 8),
                FilledButton(
                  onPressed: _busy ? null : () => _bid(requestId, _drafts[requestId] ?? bid),
                  child: myBid != null ? const Text('Update') : const Text('Bid'),
                ),
              ]),
            ]),
          ));
        },
      )),
    ]);
  }

  final Map<int, double> _drafts = {};
}
