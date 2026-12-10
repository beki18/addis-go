import 'dart:async';
import 'package:flutter/material.dart';
import 'package:latlong2/latlong.dart';
import 'package:flutter_map/flutter_map.dart';
import '../services/api.dart';
import '../services/live_events.dart';
import 'tracking_screen.dart';

/// Live bids arriving over WebSocket; customer accepts one.
class BidsScreen extends StatefulWidget {
  final bool noDrivers; // true when no driver was inside the geofence at request time
  const BidsScreen({super.key, this.noDrivers = false});
  @override
  State<BidsScreen> createState() => _BidsScreenState();
}

class _BidsScreenState extends State<BidsScreen> {
  Map<String, dynamic>? _req;
  List<dynamic> _bids = [];
  bool _busy = false;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    _refresh();
    _sub = LiveEvents.stream.listen((e) {
      if (e['type'] == 'bid:new') _refresh();
    });
  }

  Future<void> _refresh() async {
    try {
      final r = await Api.get('/rides/active');
      if (!mounted) return;
      setState(() { _req = r['request']; _bids = r['bids'] ?? []; });
    } on ApiException catch (_) {}
  }

  Future<void> _accept(int bidId) async {
    setState(() => _busy = true);
    try {
      final r = await Api.post('/rides/accept', {'bidId': bidId});
      if (!mounted) return;
      Navigator.pushReplacement(context,
          MaterialPageRoute(builder: (_) => TrackingScreen(accepted: r)));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally { if (mounted) setState(() => _busy = false); }
  }

  Future<void> _cancel() async {
    try {
      await Api.post('/rides/cancel');
      if (!mounted) return;
      Navigator.pop(context);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  void dispose() { _sub?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final req = _req;
    final sorted = [..._bids]..sort((a, b) => (a['amount'] as num).compareTo(b['amount'] as num));
    return Scaffold(
      appBar: AppBar(title: Text(req != null ? '${req['from']['name']} → ${req['to']['name']}' : 'Searching…')),
      body: req == null
          ? const Center(child: CircularProgressIndicator())
          : Column(children: [
        Container(
          width: double.infinity, color: Colors.green.shade50, padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(widget.noDrivers ? 'NO DRIVERS NEARBY — ADMIN CAN DISPATCH ONE FOR YOU'
                : 'DRIVERS ARE BIDDING FOR YOUR RIDE…', style: const TextStyle(fontWeight: FontWeight.bold)),
            Text('${req['categoryInfo'] != null ? '${req['categoryInfo']['icon']} ${req['categoryInfo']['name']} · ' : ''}'
                'system estimate ${req['estimate']} ETB'
                '${req['geofence_km'] != null ? ' · drivers within ${req['geofence_km']} km' : ''}',
                style: const TextStyle(color: Colors.grey)),
          ]),
        ),
        Expanded(child: sorted.isEmpty
            ? Center(child: Text(widget.noDrivers
                ? 'No driver is within the service radius right now.\n'
                  'We can still find you one — an operator can dispatch\n'
                  'the nearest available driver to your pick-up.'
                : 'Nearby drivers are pricing your ride — pick the bid you like'))
            : ListView.builder(
          padding: const EdgeInsets.all(12),
          itemCount: sorted.length,
          itemBuilder: (_, i) {
            final b = sorted[i];
            final amount = b['amount'] as int;
            final offer = req['estimate'] as int;  // system anchor
            return Card(child: ListTile(
              leading: CircleAvatar(child: Text('${b['name']}'.split(' ').map((w) => w[0]).take(2).join())),
              title: Text('${b['name']}'),
              subtitle: Text('★ ${b['rating']} · ${b['trips_done']} trips\n'
                  '${b['car_model'] ?? ''} · ${b['plate'] ?? ''}'
                  '${b['driverKmAway'] != null ? ' · ${b['driverKmAway']} km away' : ''}'),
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
        Padding(padding: const EdgeInsets.all(12), child: Row(children: [
          Expanded(child: OutlinedButton(onPressed: _cancel, child: const Text('Cancel search'))),
        ])),
      ]),
    );
  }
}
