package com.medical.app.ui.main.fragments

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.TextView
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.medical.app.R
import com.medical.app.data.database.AppDatabase
import com.medical.app.data.repository.ReminderHistoryRepository
import com.medical.app.ui.history.HistoryAdapter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class HistoryFragment : Fragment() {
    
    private lateinit var recyclerView: RecyclerView
    private lateinit var tvEmptyHistory: TextView
    private lateinit var historyRepository: ReminderHistoryRepository
    private lateinit var adapter: HistoryAdapter
    
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View? {
        return inflater.inflate(R.layout.fragment_history, container, false)
    }
    
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        
        val database = AppDatabase.getDatabase(requireContext())
        historyRepository = ReminderHistoryRepository(database)
        
        initViews(view)
        setupRecyclerView()
        loadHistory()
    }
    
    private fun initViews(view: View) {
        recyclerView = view.findViewById(R.id.recyclerViewHistory)
        tvEmptyHistory = view.findViewById(R.id.tvEmptyHistory)
    }
    
    private fun setupRecyclerView() {
        adapter = HistoryAdapter()
        recyclerView.layoutManager = LinearLayoutManager(requireContext())
        recyclerView.adapter = adapter
    }
    
    private fun loadHistory() {
        historyRepository.recentHistory.observe(viewLifecycleOwner) { history ->
            if (history.isNullOrEmpty()) {
                tvEmptyHistory.visibility = View.VISIBLE
                recyclerView.visibility = View.GONE
            } else {
                tvEmptyHistory.visibility = View.GONE
                recyclerView.visibility = View.VISIBLE
                adapter.submitList(history)
            }
        }
    }
}