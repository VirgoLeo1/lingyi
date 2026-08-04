package com.medical.app.ui.main.fragments

import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.Toast
import androidx.fragment.app.Fragment
import androidx.lifecycle.lifecycleScope
import com.medical.app.R
import com.medical.app.data.database.AppDatabase
import com.medical.app.data.model.EmergencyContact
import com.medical.app.data.repository.EmergencyContactRepository
import com.medical.app.utils.PermissionUtils
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class SettingsFragment : Fragment() {
    
    private lateinit var btnBatteryOptimization: Button
    private lateinit var btnEmergencyContacts: Button
    private lateinit var btnPermissions: Button
    
    private lateinit var emergencyContactRepository: EmergencyContactRepository
    
    override fun onCreateView(inflater: LayoutInflater, container: ViewGroup?, savedInstanceState: Bundle?): View? {
        return inflater.inflate(R.layout.fragment_settings, container, false)
    }
    
    override fun onViewCreated(view: View, savedInstanceState: Bundle?) {
        super.onViewCreated(view, savedInstanceState)
        
        val database = AppDatabase.getDatabase(requireContext())
        emergencyContactRepository = EmergencyContactRepository(database)
        
        initViews(view)
    }
    
    private fun initViews(view: View) {
        btnBatteryOptimization = view.findViewById(R.id.btnBatteryOptimization)
        btnEmergencyContacts = view.findViewById(R.id.btnEmergencyContacts)
        btnPermissions = view.findViewById(R.id.btnPermissions)
        
        btnBatteryOptimization.setOnClickListener {
            openBatteryOptimizationSettings()
        }
        
        btnEmergencyContacts.setOnClickListener {
            showEmergencyContactsDialog()
        }
        
        btnPermissions.setOnClickListener {
            requestAllPermissions()
        }
    }
    
    private fun openBatteryOptimizationSettings() {
        PermissionUtils.openBatteryOptimizationSettings(requireContext())
        Toast.makeText(requireContext(), "请找到本应用并选择'不优化'", Toast.LENGTH_LONG).show()
    }
    
    private fun showEmergencyContactsDialog() {
        lifecycleScope.launch {
            val contacts = withContext(Dispatchers.IO) {
                emergencyContactRepository.allContacts.value ?: emptyList()
            }
            
            val contactNames = contacts.map { "${it.name} (${it.phoneNumber})" }.toTypedArray()
            
            val builder = android.app.AlertDialog.Builder(requireContext())
            builder.setTitle("紧急联系人")
            
            if (contacts.isEmpty()) {
                builder.setMessage("暂无紧急联系人，是否添加？")
                builder.setPositiveButton("添加") { _, _ ->
                    addEmergencyContact()
                }
            } else {
                builder.setItems(contactNames) { _, which ->
                    val contact = contacts[which]
                    showContactOptionsDialog(contact)
                }
                builder.setPositiveButton("添加") { _, _ ->
                    addEmergencyContact()
                }
            }
            
            builder.setNegativeButton("取消", null)
            builder.show()
        }
    }
    
    private fun showContactOptionsDialog(contact: EmergencyContact) {
        val options = arrayOf("编辑", "删除", "取消")
        
        android.app.AlertDialog.Builder(requireContext())
            .setTitle(contact.name)
            .setItems(options) { _, which ->
                when (which) {
                    0 -> editEmergencyContact(contact)
                    1 -> deleteEmergencyContact(contact)
                }
            }
            .show()
    }
    
    private fun addEmergencyContact() {
        val dialogView = layoutInflater.inflate(R.layout.dialog_emergency_contact, null)
        val etName = dialogView.findViewById<EditText>(R.id.etContactName)
        val etPhone = dialogView.findViewById<EditText>(R.id.etContactPhone)
        val etRelationship = dialogView.findViewById<EditText>(R.id.etRelationship)
        
        android.app.AlertDialog.Builder(requireContext())
            .setTitle("添加紧急联系人")
            .setView(dialogView)
            .setPositiveButton("保存") { _, _ ->
                val name = etName.text.toString().trim()
                val phone = etPhone.text.toString().trim()
                val relationship = etRelationship.text.toString().trim()
                
                if (name.isEmpty() || phone.isEmpty()) {
                    Toast.makeText(requireContext(), "请填写姓名和电话", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                
                lifecycleScope.launch {
                    val contact = EmergencyContact(
                        name = name,
                        phoneNumber = phone,
                        relationship = relationship
                    )
                    withContext(Dispatchers.IO) {
                        emergencyContactRepository.insertContact(contact)
                    }
                    Toast.makeText(requireContext(), "联系人已添加", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }
    
    private fun editEmergencyContact(contact: EmergencyContact) {
        val dialogView = layoutInflater.inflate(R.layout.dialog_emergency_contact, null)
        val etName = dialogView.findViewById<EditText>(R.id.etContactName)
        val etPhone = dialogView.findViewById<EditText>(R.id.etContactPhone)
        val etRelationship = dialogView.findViewById<EditText>(R.id.etRelationship)
        
        etName.setText(contact.name)
        etPhone.setText(contact.phoneNumber)
        etRelationship.setText(contact.relationship)
        
        android.app.AlertDialog.Builder(requireContext())
            .setTitle("编辑紧急联系人")
            .setView(dialogView)
            .setPositiveButton("保存") { _, _ ->
                val name = etName.text.toString().trim()
                val phone = etPhone.text.toString().trim()
                val relationship = etRelationship.text.toString().trim()
                
                if (name.isEmpty() || phone.isEmpty()) {
                    Toast.makeText(requireContext(), "请填写姓名和电话", Toast.LENGTH_SHORT).show()
                    return@setPositiveButton
                }
                
                lifecycleScope.launch {
                    val updatedContact = contact.copy(
                        name = name,
                        phoneNumber = phone,
                        relationship = relationship
                    )
                    withContext(Dispatchers.IO) {
                        emergencyContactRepository.updateContact(updatedContact)
                    }
                    Toast.makeText(requireContext(), "联系人已更新", Toast.LENGTH_SHORT).show()
                }
            }
            .setNegativeButton("取消", null)
            .show()
    }
    
    private fun deleteEmergencyContact(contact: EmergencyContact) {
        lifecycleScope.launch {
            withContext(Dispatchers.IO) {
                emergencyContactRepository.deleteContact(contact)
            }
            Toast.makeText(requireContext(), "联系人已删除", Toast.LENGTH_SHORT).show()
        }
    }
    
    private fun requestAllPermissions() {
        PermissionUtils.requestAllPermissions(requireActivity())
        Toast.makeText(requireContext(), "请在弹窗中允许所有权限", Toast.LENGTH_LONG).show()
    }
}