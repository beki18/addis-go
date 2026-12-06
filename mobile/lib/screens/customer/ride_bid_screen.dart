import 'dart:async';
import 'package:flutter/material.dart';
import '../../services/api.dart';
import '../../services/live_events.dart';
import 'ride_track_screen.dart';

/// Shows the customer's open request and the driver bids as they arrive
/// live over WebSocket. Accepting a bid starts the trip (PIN shown).
class RideBidScreen extends StatefulWidget {
  const RideBidScreen({super.key, this.fullScreenDialog = false});
  final bool fullScreenDialog;
  @override
  State<RideBidScreen> createState() => _RideBidScreenState();
}

class _RideBidScreenState extends State<RideBidScreen> {
  Map<String, dynamic>? _req;
  List<dynamic> _bids = [];
  bool _busy = false;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    _refresh();
    _sub = LiveEvents.stream.listen((e) {
      if (e['type'] == 'bid:new' || e['type'] == 'request:matched') _refresh();
    });
  }

  Future<void> _refresh() async {
    try {
      final r = await Api.get('/rides/active');
      if (!mounted) return;
      setState(() { _req = r['request']; _bids = r['bids'] ?? []; });
      if (r['request'] == null && r['trip'] != null) {
        // matched already
        Navigator.pushReplacement(context, MaterialPageRoute(
            builder: (_) => const RideTrackScreen()));
      }
    } on ApiException catch (_) {}
  }

  Future<void> _accept(int bidId) async {
    setState(() => _busy = true);
    try {
      final r = await Api.post('/rides/accept', {'bidId': bidId});
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(
          builder: (_) => RideTrackScreen(accepted: r)));
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  Future<void> _cancel() async {
    try {
      await Api.post('/rides/cancel');
      if (!mounted) return;
      Navigator.pop(context);
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  @override
  void dispose() { _sub?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final req = _req;
    final sorted = [..._bids]..sort((a, b) =>
        (a['amount'] as num).compareTo(b['amount'] as num));
    return Scaffold(
      appBar: AppBar(
        title: Text(req != null ? '${req['from']} → ${req['to']}' : 'Searching…'),
        leading: widget.fullScreenDialog ? null : null,
      ),
      body: req == null
          ? const Center(child: CircularProgressIndicator())
          : Column(children: [
        Container(
          width: double.infinity,
          color: Colors.green.shade50,
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            const Text('LOOKING FOR DRIVERS…',
                style: TextStyle(fontWeight: FontWeight.bold)),
            Text('Your offer: ${req['offer']} ETB · estimate ${req['estimate']} ETB',
                style: const TextStyle(color: Colors.grey)),
          ]),
        ),
        Expanded(child: sorted.isEmpty
            ? const Center(child: Text('Nearby drivers are reviewing your offer…'))
            : ListView.builder(
          padding: const EdgeInsets.all(12),
          itemCount: sorted.length,
          itemBuilder: (_, i) {
            final b = sorted[i];
            final amount = b['amount'] as int;
            final offer = req['offer'] as int;
            return Card(child: ListTile(
              leading: CircleAvatar(child: Text('${b['name']}'.split(' ').map((w) => w[0]).take(2).join())),
              title: Text('${b['name']}'),
              subtitle: Text('★ ${b['rating']} · ${b['trips_done']} trips\n${b['car_model'] ?? ''} · ${b['plate'] ?? ''}'),
              isThreeLine: true,
              trailing: Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                Text('$amount ETB', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18)),
                Text(amount > offer ? '+${amount - offer}' : '${amount - offer}',
                    style: TextStyle(fontSize: 12, color: amount > offer ? Colors.red : Colors.green)),
              ]),
              onTap: _busy ? null : () => _accept(b['id']),
            ));
          },
        )),
        Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            Expanded(child: OutlinedButton(onPressed: _cancel,
                child: const Text('Cancel search'))),
          ]),
        ),
      ]),
    );
  }
}
