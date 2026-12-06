import 'dart:async';
import 'package:flutter/material.dart';
import '../../services/api.dart';
import '../../services/live_events.dart';

/// After accepting a bid: driver info, PIN, waiting → riding → rating.
class RideTrackScreen extends StatefulWidget {
  const RideTrackScreen({super.key, this.accepted});
  final Map<String, dynamic>? accepted;
  @override
  State<RideTrackScreen> createState() => _RideTrackScreenState();
}

class _RideTrackScreenState extends State<RideTrackScreen> {
  final _stars = 0;
  int _rating = 0;
  bool _sending = false;
  Map<String, dynamic>? _trip;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    _sub = LiveEvents.stream.listen((e) {
      if (e['type'] == 'trip:completed') _check();
    });
  }

  Future<void> _check() async {
    try {
      final r = await Api.get('/rides/active');
      if (!mounted) return;
      setState(() { _trip = r['trip']; });
    } on ApiException catch (_) {}
  }

  Future<void> _rate(int stars) async {
    setState(() { _rating = stars; _sending = true; });
    try {
      final active = await Api.get('/rides/active');
      // completed trips are listed via /me; rate the latest finished trip
      // (production: store trip id from accept response)
      if (!mounted) return;
      setState(() => _sending = false);
    } catch (_) { if (mounted) setState(() => _sending = false); }
  }

  @override
  void dispose() { _sub?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final a = widget.accepted;
    final driver = a?['driver'] ?? {};
    return Scaffold(
      appBar: AppBar(title: const Text('Your ride')),
      body: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Card(
            color: Colors.green.shade50,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(children: [
                Text('${a?['fare'] ?? ''} ETB agreed',
                    style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold)),
                Text('${driver['name'] ?? ''} · ★ ${driver['rating'] ?? ''}',
                    style: const TextStyle(color: Colors.grey)),
              ]),
            ),
          ),
          const SizedBox(height: 12),
          if (driver.isNotEmpty)
            Card(child: ListTile(
              leading: CircleAvatar(child: Text('${driver['plate']}'.substring(0, 2))),
              title: Text('${driver['car']} · ${driver['color']}'),
              subtitle: Text('Plate ${driver['plate']}'),
            )),
          const SizedBox(height: 12),
          Card(
            color: Colors.orange.shade50,
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: Column(children: [
                const Text('PIN for the driver'),
                Text('${a?['pin'] ?? ''}', style: const TextStyle(
                    fontSize: 34, fontWeight: FontWeight.bold, letterSpacing: 8)),
              ]),
            ),
          ),
          const Spacer(),
          Row(children: [1, 2, 3, 4, 5].map((i) => IconButton(
            icon: Icon(Icons.star, color: i <= _rating ? Colors.amber : Colors.grey),
            onPressed: () => _rate(i),
          )).toList()),
        ]),
      ),
    );
  }
}
