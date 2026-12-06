import 'dart:async';
import 'package:flutter/material.dart';
import '../../services/api.dart';
import '../../services/live_events.dart';
import '../support_screen.dart';
import 'ride_bid_screen.dart';

class CustomerHome extends StatefulWidget {
  const CustomerHome({super.key});
  @override
  State<CustomerHome> createState() => _CustomerHomeState();
}

class _CustomerHomeState extends State<CustomerHome> {
  List<dynamic> _locs = [];
  Map<String, dynamic>? _me;
  StreamSubscription? _sub;

  @override
  void initState() {
    super.initState();
    _load();
    _sub = LiveEvents.stream.listen((e) { _checkActive(); });
  }

  Future<void> _load() async {
    final locs = await Api.get('/locations');
    final me = await Api.get('/me');
    setState(() { _locs = locs as List; _me = me; });
    await _checkActive();
  }

  /// If there is an open request or active trip, jump straight there.
  Future<void> _checkActive() async {
    try {
      final r = await Api.get('/rides/active');
      if (!mounted) return;
      if (r['request'] != null) {
        Navigator.push(context, MaterialPageRoute(
            builder: (_) => const RideBidScreen(fullScreenDialog: true)));
      }
    } on ApiException catch (_) {}
  }

  @override
  void dispose() { _sub?.cancel(); super.dispose(); }

  Future<void> _logout() async {
    await Api.saveToken(null);
    LiveEvents.disconnect();
    if (!mounted) return;
    Navigator.pushNamedAndRemoveUntil(context, '/', (_) => false);
  }

  @override
  Widget build(BuildContext context) {
    final user = _me?['user'];
    return Scaffold(
      appBar: AppBar(
        title: const Text('Addis Go'),
        actions: [
          IconButton(icon: const Icon(Icons.support_agent),
              onPressed: () => Navigator.push(context,
                  MaterialPageRoute(builder: (_) => const SupportScreen()))),
          IconButton(icon: const Icon(Icons.logout), onPressed: _logout),
        ],
      ),
      body: _locs.isEmpty
          ? const Center(child: CircularProgressIndicator())
          : const _RideForm(),
      bottomNavigationBar: null,
    );
  }
}

class _RideForm extends StatefulWidget {
  const _RideForm();
  @override
  State<_RideForm> createState() => _RideFormState();
}

class _RideFormState extends State<_RideForm> {
  List<dynamic> _locs = [];
  int? _fromId, _toId;
  Map<String, dynamic>? _est;
  double _offer = 0;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    final r = await Api.get('/locations');
    setState(() => _locs = r as List);
    if (_locs.length >= 2) {
      _fromId = _locs[0]['id'];
      _toId = _locs[1]['id'];
      await _estimate();
    }
  }

  Future<void> _estimate() async {
    if (_fromId == null || _toId == null) return;
    try {
      final r = await Api.post('/estimate', {'fromId': _fromId, 'toId': _toId});
      setState(() { _est = r; _offer = (r['estimate'] as num).toDouble(); });
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    }
  }

  Future<void> _send() async {
    setState(() => _busy = true);
    try {
      await Api.post('/rides', {
        'fromId': _fromId, 'toId': _toId,
        'offer': _offer.round(), 'paymentMethod': 'cash',
      });
      if (!mounted) return;
      Navigator.push(context, MaterialPageRoute(
          builder: (_) => const RideBidScreen(fullScreenDialog: true)));
    } on ApiException catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
      }
    } finally { if (mounted) setState(() => _busy = false); }
  }

  @override
  Widget build(BuildContext context) {
    final est = _est?['estimate'] as num?;
    final km = _est?['km'] as num?;
    final diff = est != null ? _offer.round() - est : 0;
    return ListView(padding: const EdgeInsets.all(16), children: [
      DropdownButtonFormField<int>(
        value: _fromId,
        decoration: const InputDecoration(labelText: 'Pick-up'),
        items: _locs.map<DropdownMenuItem<int>>((l) =>
            DropdownMenuItem(value: l['id'] as int, child: Text(l['name']))).toList(),
        onChanged: (v) { _fromId = v; _estimate(); },
      ),
      const SizedBox(height: 10),
      DropdownButtonFormField<int>(
        value: _toId,
        decoration: const InputDecoration(labelText: 'Destination'),
        items: _locs.map<DropdownMenuItem<int>>((l) =>
            DropdownMenuItem(value: l['id'] as int, child: Text(l['name']))).toList(),
        onChanged: (v) { _toId = v; _estimate(); },
      ),
      const SizedBox(height: 16),
      if (est != null) ...[
        Text('${_offer.round()} ETB',
            style: const TextStyle(fontSize: 34, fontWeight: FontWeight.bold)),
        Text(
          diff == 0 ? 'at estimate'
          : diff > 0 ? '+$diff above · drivers come faster'
          : '−${-diff} below · drivers may counter',
          style: TextStyle(color: diff > 0 ? Colors.red : Colors.green),
        ),
        Slider(
          value: _offer,
          min: (est.toDouble() - 300).clamp(100, 100000).toDouble(),
          max: (est.toDouble() + 500),
          divisions: 80,
          label: '${_offer.round()} ETB',
          onChanged: (v) => setState(() => _offer = v),
        ),
        Wrap(spacing: 8, children: [
          ActionChip(label: Text('Estimate $est'), onPressed: () =>
              setState(() => _offer = est.toDouble())),
          ActionChip(label: const Text('−50'), onPressed: () =>
              setState(() => _offer = (_offer - 50).clamp(50, 1e6))),
          ActionChip(label: const Text('+50'), onPressed: () =>
              setState(() => _offer += 50)),
          ActionChip(label: const Text('−100'), onPressed: () =>
              setState(() => _offer = (_offer - 100).clamp(50, 1e6))),
        ]),
        const SizedBox(height: 8),
        Text('${km!.toStringAsFixed(1)} km · estimate $est ETB',
            style: const TextStyle(color: Colors.grey)),
        const SizedBox(height: 16),
        FilledButton(
          onPressed: (_busy || _fromId == _toId) ? null : _send,
          child: _busy
              ? const LinearProgressIndicator()
              : Text('Send offer · ${_offer.round()} ETB'),
        ),
      ],
    ]);
  }
}
