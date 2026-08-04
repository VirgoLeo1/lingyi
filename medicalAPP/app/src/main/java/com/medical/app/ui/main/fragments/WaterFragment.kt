package com.medical.app.ui.main.fragments

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import com.medical.app.R
import com.medical.app.data.database.AppDatabase
import com.medical.app.data.model.ReminderHistory
import com.medical.app.data.model.WaterReminder
import com.medical.app.data.repository.ReminderHistoryRepository
import com.medical.app.data.repository.WaterReminderRepository
import com.medical.app.utils.ReminderUtils
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.SimpleDateFormat
import java.util.*

class WaterFragment : Fragment() {
    
    private lateinit var tvCurrentCount: TextView
    private lateinit var tvTargetCount: TextView
    private lateinit var btnAddWater: Button
    private lateinit var btnSettings: Button
    
    private lateinit var waterReminderRepository: WaterReminderRepository
    private lateinit var historyRepository: ReminderHistoryRepository
    private var currentCount: Int = 0
    private var waterReminder: WaterReminder? = null
    
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View? {
        return inflater.inflate(R.layout.fragment_water, container, false)
    }
    
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        
        val database = AppDatabase.getDatabase(requireContext())
        waterReminderRepository = WaterReminderRepository(database)
        historyRepository = ReminderHistoryRepository(database)
        
        initViews(view)
        loadWaterReminder()
    }
    
    private fun initViews(view: View) {
        tvCurrentCount = view.findViewById(R.id.tvCurrentCount)
        tvTargetCount = view.findViewById(R.id.tvTargetCount)
        btnAddWater = view.findViewById(R.id.btnAddWater)
        btnSettings = view.findViewById(R.id.btnSettings)
        
        btnAddWater.setOnClickListener {
            addWater()
        }
        
        btnSettings.setOnClickListener {
            showWaterSettings()
        }
    }
    
    private fun loadWaterReminder() {
        lifecycleScope.launch {
            waterReminder = withContext(Dispatchers.IO) {
                waterReminderRepository.getWaterReminderSync()
            }
            
            waterReminder?.let {
                tvTargetCount.text = "目标：${it.targetCount} 杯"
                updateCurrentCount()
            } ?: run {
                val defaultReminder = WaterReminder()
                withContext(Dispatchers.IO) {
                    waterReminderRepository.insertWaterReminder(defaultReminder)
                }
                waterReminder = defaultReminder
                tvTargetCount.text = "目标：${defaultReminder.targetCount} 杯"
            }
        }
    }
    
    private fun updateCurrentCount() {
        tvCurrentCount.text = "已喝：$currentCount 杯"
    }
    
    private fun addWater() {
        currentCount++
        updateCurrentCount()
        
        lifecycleScope.launch {
            val today = SimpleDateFormat("yyyy-MM-dd", Locale.getDefault()).format(Date())
            val history = ReminderHistory(
                type = "water",
                name = "喝水 - $today",
                scheduledTime = System.currentTimeMillis(),
                actualTime = System.currentTimeMillis(),
                status = "taken"
            )
            
            withContext(Dispatchers.IO) {
                historyRepository.insertHistory(history)
            }
        }
        
        Toast.makeText(requireContext(), "太棒了！继续保持", Toast.LENGTH_SHORT).show()
        
        waterReminder?.let {
            if (currentCount >= it.targetCount) {
                Toast.makeText(requireContext(), "恭喜！今天喝水目标已完成！", Toast.LENGTH_LONG).show()
            }
        }
    }
    
    private fun showWaterSettings() {
        val builder = android.app.AlertDialog.Builder(requireContext())
        builder.setTitle("喝水设置")
        
        val dialogView = layoutInflater.inflate(R.layout.dialog_water_settings, null)
        val etTargetCount = dialogView.findViewById<EditText>(R.id.etTargetCount)
        val etInterval = dialogView.findViewById<EditText>(R.id.etInterval)
        
        waterReminder?.let {
            etTargetCount.setText(it.targetCount.toString())
            etInterval.setText(it.intervalMinutes.toString())
        }
        
        builder.setView(dialogView)
        builder.setPositiveButton("保存") { _, _ ->
            val targetCount = etTargetCount.text.toString().toIntOrNull() ?: 8
            val interval = etInterval.text.toString().toIntOrNull() ?: 120
            
            lifecycleScope.launch {
                val reminder = WaterReminder(
                    id = waterReminder?.id ?: 0,
                    targetCount = targetCount,
                    intervalMinutes = interval
                )
                
                withContext(Dispatchers.IO) {
                    if (waterReminder == null) {
                        waterReminderRepository.insertWaterReminder(reminder)
                    } else {
                        waterReminderRepository.updateWaterReminder(reminder)
                    }
                }
                
                waterReminder = reminder
                tvTargetCount.text = "目标：$targetCount 杯"
                ReminderUtils.scheduleWaterReminder(requireContext(), reminder)
                Toast.makeText(requireContext(), "设置已保存", Toast.LENGTH_SHORT).show()
            }
        }
        
        builder.setNegativeButton("取消", null)
        builder.show()
    }
}