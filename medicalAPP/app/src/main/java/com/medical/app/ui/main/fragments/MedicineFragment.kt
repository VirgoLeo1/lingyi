package com.medical.app.ui.main.fragments

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.medical.app.R
import com.medical.app.data.database.AppDatabase
import com.medical.app.data.model.Medicine
import com.medical.app.data.repository.MedicineRepository
import com.medical.app.ui.medicine.AddMedicineActivity
import com.medical.app.ui.medicine.MedicineAdapter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MedicineFragment : Fragment() {
    
    private lateinit var recyclerView: RecyclerView
    private lateinit var btnAddMedicine: Button
    private lateinit var medicineRepository: MedicineRepository
    private lateinit var adapter: MedicineAdapter
    
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View? {
        return inflater.inflate(R.layout.fragment_medicine, container, false)
    }
    
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        
        val database = AppDatabase.getDatabase(requireContext())
        medicineRepository = MedicineRepository(database)
        
        initViews(view)
        setupRecyclerView()
        loadMedicines()
    }
    
    private fun initViews(view: View) {
        recyclerView = view.findViewById(R.id.recyclerViewMedicines)
        btnAddMedicine = view.findViewById(R.id.btnAddMedicine)
        
        btnAddMedicine.setOnClickListener {
            val intent = Intent(requireContext(), AddMedicineActivity::class.java)
            startActivity(intent)
        }
    }
    
    private fun setupRecyclerView() {
        adapter = MedicineAdapter(
            onEditClick = { medicine ->
                val intent = Intent(requireContext(), AddMedicineActivity::class.java).apply {
                    putExtra("medicine_id", medicine.id)
                }
                startActivity(intent)
            },
            onDeleteClick = { medicine ->
                deleteMedicine(medicine)
            },
            onToggleClick = { medicine ->
                toggleMedicine(medicine)
            }
        )
        
        recyclerView.layoutManager = LinearLayoutManager(requireContext())
        recyclerView.adapter = adapter
    }
    
    private fun loadMedicines() {
        medicineRepository.allMedicines.observe(viewLifecycleOwner) { medicines ->
            adapter.submitList(medicines)
        }
    }
    
    private fun deleteMedicine(medicine: Medicine) {
        lifecycleScope.launch {
            withContext(Dispatchers.IO) {
                medicineRepository.deleteMedicine(medicine)
            }
            Toast.makeText(requireContext(), "已删除", Toast.LENGTH_SHORT).show()
        }
    }
    
    private fun toggleMedicine(medicine: Medicine) {
        lifecycleScope.launch {
            withContext(Dispatchers.IO) {
                medicineRepository.updateMedicineStatus(medicine.id, !medicine.isEnabled)
            }
            val status = if (medicine.isEnabled) "已禁用" else "已启用"
            Toast.makeText(requireContext(), status, Toast.LENGTH_SHORT).show()
        }
    }
}